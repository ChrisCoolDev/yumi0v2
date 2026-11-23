const { chatWithLLM, analyzeIntentWithLLM } = require('./llm');
const { getCatalogText, formatPrice } = require('./catalog');
const {
  getOrCreateOrder,
  addItem,
  removeItem,
  clearOrder,
  finalizeOrder,
  calculateTotal,
  setPaymentReference,
} = require('./order');
const { isDbEnabled, query } = require('./db');
const {
  getCachedDefaultMerchant,
  getConversationKey,
  getMerchantKey,
  normalizePhone,
} = require('./merchant');
const { initializePayment, processPayment, formatPhoneNumber, getChannelCode, checkPaymentStatus } = require('./payment');
const { notifyMerchant, notifyDriver, notifyClient, sendMessages, sendButtonMsg } = require('./notify');
const { onPaymentConfirmed } = require('./payment-events');
const {
  registerDelivery,
  assignDriver,
  handleDriverCommand,
  getDelivery,
  getAllDeliveries,
  updateDeliveryStatus,
  isDriver,
  isMerchant,
} = require('./delivery');
const { detectLanguage, getUserLanguage, setUserLanguage, clearUserLanguage, t } = require('./i18n');
const fallbackZones = require('../data/zones.json');

const conversations = new Map();
const userStates = new Map();
const greeted = new Set();

const MAX_HISTORY = 12;

function buildContext(input, pushName, text) {
  if (typeof input === 'object' && input.sender) {
    const merchant = input.merchant || getCachedDefaultMerchant();
    return {
      merchant,
      merchantId: getMerchantKey(merchant),
      sender: input.sender,
      pushName: input.pushName || pushName || 'Client',
      text: input.text || text || '',
      userKey: getConversationKey(merchant, input.sender),
    };
  }

  const merchant = getCachedDefaultMerchant();
  return {
    merchant,
    merchantId: getMerchantKey(merchant),
    sender: input,
    pushName: pushName || 'Client',
    text: text || '',
    userKey: getConversationKey(merchant, input),
  };
}

function getHistory(userKey) {
  if (!conversations.has(userKey)) conversations.set(userKey, []);
  return conversations.get(userKey);
}

async function getState(userKey) {
  if (isDbEnabled()) {
    try {
      const res = await query('SELECT step, data FROM user_states WHERE user_key = $1', [userKey]);
      if (res.rows.length > 0) {
        return { step: res.rows[0].step, data: res.rows[0].data };
      }
    } catch(e) { console.error('Error fetching state:', e); }
  }
  return userStates.get(userKey) || { step: 'normal', data: {} };
}

async function setState(userKey, step, data = {}) {
  const currentState = await getState(userKey);
  const newData = { ...currentState.data, ...data };
  if (isDbEnabled()) {
    try {
      await query(
        `INSERT INTO user_states (user_key, step, data, updated_at) 
         VALUES ($1, $2, $3, NOW()) 
         ON CONFLICT (user_key) DO UPDATE SET step = EXCLUDED.step, data = EXCLUDED.data, updated_at = NOW()`,
        [userKey, step, newData]
      );
    } catch(e) { console.error('Error setting state:', e); }
  }
  userStates.set(userKey, { step, data: newData });
}

async function clearState(userKey) {
  if (isDbEnabled()) {
    try {
      await query('DELETE FROM user_states WHERE user_key = $1', [userKey]);
    } catch(e) { console.error('Error clearing state:', e); }
  }
  userStates.delete(userKey);
}

// ─── Détecte les messages sans intention claire ──────────────────────────────
// Ces messages ne doivent pas déclencher le LLM si une livraison est en cours

function isRandomMessage(text) {
  const randomPatterns = [
    // Acquiescements
    'ok', 'okay', 'oke', 'k', 'okey', 'ok!', 'ok.',
    // Remerciements
    'merci', 'merci !', 'merci!', 'merci beaucoup', 'merci bien',
    'thanks', 'thank you', 'thx', 'ty', 'thanks a lot', 'thank u',
    // Confirmations vides
    "d'accord", 'daccord', 'entendu', 'compris', 'vu', 'reçu', 'recu',
    'noted', 'got it', 'understood', 'roger', 'copy',
    // Réactions positives courtes
    'cool', 'super', 'bien', 'parfait', 'nickel', 'ça marche', 'ca marche',
    'great', 'nice', 'perfect', 'awesome', 'excellent', 'génial', 'genial',
    'top', 'sympa', 'bonne', 'bonne nouvelle',
    // Mots vides / réponses réflexes
    'oui', 'yes', 'non', 'no', 'ah', 'oh', 'ha', 'hm', 'hmm', 'haha',
    'lol', 'mdr', 'xd', 'nan', 'nope', 'ouais', 'yep', 'yup', 'yea', 'yeah',
    'weh', 'bon', 'bah', 'eh', 'mhm',
    // Salutations tardives
    'bonjour', 'bonsoir', 'salut', 'hi', 'hello', 'hey', 'yo', 'coucou', 'cc',
    'good morning', 'good evening', 'bsr', 'bjr', 'slt',
    // Ponctuation seule ou emojis courants
    '!', '.', '...', ':)', ':D', '😊', '🙏', '👍', '👌', '❤️', '🔥', '✅', '😁', '😄',
    '💯', '🤝', '😂', '🤣', '👏', '🙌', '💪', '♥️', '😍', '🥰', '👋',
    // Acquiescement + merci
    'ok merci', 'okay merci', 'ok thanks', 'merci beaucoup', 'thanks a lot',
    'ok parfait', 'ok super', 'ok cool', 'ok bien', 'ok nickel',
    'alright', 'aight', 'bet', 'ça roule', 'ca roule',
  ];

  const normalized = text.toLowerCase().trim();

  // Correspond exactement à un pattern
  if (randomPatterns.includes(normalized)) return true;

  // Très court et sans chiffre ni mot-clé de commande
  if (normalized.length <= 3 && !/\d/.test(normalized)) return true;

  // Message constitué uniquement d'emojis/ponctuation
  const stripped = normalized.replace(/[\s\p{Emoji_Presentation}\p{Extended_Pictographic}!?.,:;()]+/gu, '');
  if (stripped.length === 0) return true;

  return false;
}

// ─── Vérifie si le client a une livraison active (non encore livrée) ─────────

function getActiveDelivery(ctx) {
  const all = getAllDeliveries(ctx.merchant);
  return all.find(
    (d) => d.clientJid === ctx.sender && d.status !== 'delivered',
  ) || null;
}

// ─── Réponse "commande en cours" localisée ────────────────────────────────────

function getOrderInProgressReply(userKey) {
  const lang = getUserLanguage(userKey);
  if (lang === 'en') {
    return "Your order is already on its way! We'll let you know as soon as it's delivered :)";
  }
  return "Ta commande est déjà en route ! On te prévient dès que c'est livré :)";
}

/**
 * Main message handler
 */
async function handleMessage(input, pushNameArg, textArg) {
  const ctx = buildContext(input, pushNameArg, textArg);
  const text = ctx.text;
  const trimmed = text.trim().toLowerCase();
  const state = await getState(ctx.userKey);

  // ─── Merchant commands ──────────────────────────────
  const isMerch = isMerchant(ctx.sender, ctx.merchant);
  console.log(`[DEBUG] merchant=${ctx.merchant.slug || ctx.merchantId}, sender=${ctx.sender}, isMerchant=${isMerch}`);
  if (isMerch) {
    if (trimmed === '#client' || trimmed === '#menu' || trimmed === '#catalogue' || trimmed === '#cart' || trimmed === '#panier') {
      // let it fall through
    } else {
      const r = await handleMerchantCommand(ctx, text, trimmed);
      if (r) return r;
      return 'Je suis ton assistant commerçant.\nCommandes :\n- "prêt [numéro]" : marquer prêt\n- "livreur [numéro]" : assigner\n- "liste" : voir les commandes actives\n\nTape "#client" pour tester le bot comme un client.';
    }
  }

  // ─── Driver commands ────────────────────────────────
  if (isDriver(ctx.sender, ctx.merchant)) {
    const r = await handleDriverMessage(ctx, text, trimmed);
    if (r) return r;
  }

  // ─── Detect language on first interaction ───────────
  if (!greeted.has(ctx.userKey)) {
    const lang = detectLanguage(text);
    setUserLanguage(ctx.userKey, lang);
  }

  // ─── Hash commands ──────────────────────────────────
  if (trimmed === '#menu' || trimmed === '#aide' || trimmed === '#help' || trimmed === '#client') {
    await setState(ctx.userKey, 'awaiting_menu_collection_mode');
    return buildMenuCollectionModeButtons(ctx);
  }

  if (trimmed === '#catalogue' || trimmed === '#catalog' || trimmed === '#carte') {
    await setState(ctx.userKey, 'awaiting_menu_collection_mode');
    return buildMenuCollectionModeButtons(ctx);
  }

  if (trimmed === '#panier' || trimmed === '#cart') {
    return getInvoiceSummary(ctx, getOrCreateOrder(ctx));
  }

  if (trimmed === '#me' || trimmed === '#id') {
    return `Ton identifiant WhatsApp :\n*${ctx.sender}*`;
  }

  if (trimmed === '#vider' || trimmed === '#clear') {
    clearOrder(ctx);
    await clearState(ctx.userKey);
    return t(ctx.userKey, 'cartCleared');
  }

  if (trimmed === '#reset') {
    conversations.delete(ctx.userKey);
    clearOrder(ctx);
    await clearState(ctx.userKey);
    greeted.delete(ctx.userKey);
    clearUserLanguage(ctx.userKey);
    return t(ctx.userKey, 'resetDone');
  }

  if (trimmed === '#annuler' || trimmed === '#cancel') {
    await clearState(ctx.userKey);
    return t(ctx.userKey, 'cancelled');
  }

  // ─── 🔒 Garde : commande en cours de livraison ──────
  // Avant toute la machine à états, on vérifie si une livraison est active.
  // Si oui, les messages random sont interceptés ici sans appeler le LLM.
  const activeDelivery = getActiveDelivery(ctx);

  if (activeDelivery) {
    // Court-circuit immédiat pour les messages sans intention
    if (isRandomMessage(trimmed)) {
      return getOrderInProgressReply(ctx.userKey);
    }

    // Même pour les états de paiement en attente, on bloque
    if (state.step === 'awaiting_payment_confirmation') {
      return t(ctx.userKey, 'paymentPending');
    }

    // Pour les autres messages (vraie question), on laisse le LLM répondre
    // mais avec le contexte "livraison en cours" injecté dans le prompt.
    // Le LLM est instruit de ne pas proposer de menu dans ce cas.
    // On saute la machine à états normale pour éviter les conflits.
    return await handleWithDeliveryContext(ctx, text, trimmed, activeDelivery);
  }

  // ─── State machine ─────────────────────────────────

  if (state.step === 'awaiting_confirmation') {
    return await handleConfirmationChoice(ctx, trimmed);
  }

  if (state.step === 'awaiting_menu_collection_mode') {
    return await handleMenuCollectionModeChoice(ctx, trimmed);
  }

  if (state.step === 'awaiting_category_choice') {
    return await handleCategoryChoice(ctx, text);
  }

  if (state.step === 'awaiting_catalog_choice') {
    return await handleCatalogChoice(ctx, text, trimmed);
  }

  if (state.step === 'awaiting_continue_shopping') {
    return await handleContinueShoppingChoice(ctx, trimmed);
  }

  if (state.step === 'awaiting_collection_mode') {
    return await handleCollectionModeChoice(ctx, trimmed);
  }

  if (state.step === 'awaiting_payment_method') {
    return await handlePaymentMethodChoice(ctx, trimmed);
  }

  if (state.step === 'awaiting_phone') {
    return await handlePhoneInput(ctx, trimmed);
  }

  if (state.step === 'awaiting_zone') {
    return await handleZoneChoice(ctx, text, trimmed);
  }

  if (state.step === 'awaiting_address') {
    return await handleAddressInput(ctx, text);
  }

  if (state.step === 'awaiting_payment_confirmation') {
    return t(ctx.userKey, 'paymentPending');
  }

  // ─── Flow Responses ─────────────────────────────────
  if (text.startsWith('__FLOW_RESPONSE__:')) {
    const jsonStr = text.replace('__FLOW_RESPONSE__:', '');
    try {
      const data = JSON.parse(jsonStr);
      const collectionMode = data.collection_mode;
      const selectedItemIds = data.selected_items || [];
      
      clearOrder(ctx);
      for (const id of selectedItemIds) {
        await addItem(ctx, id, 1);
      }
      
      const order = getOrCreateOrder(ctx);
      if (order.items.length > 0) {
        await setState(ctx.userKey, 'awaiting_payment_method', { collectionMode });
        return [
          getInvoiceSummary(ctx, order),
          buildPaymentButtons(ctx)
        ];
      } else {
        return await sendMenuFlow(ctx);
      }
    } catch(e) {
      console.error(e);
      return t(ctx.userKey, 'technicalError');
    }
  }

  // ─── First message: greeting + menu ─────────────────
  if (!greeted.has(ctx.userKey)) {
    greeted.add(ctx.userKey);
    const order = getOrCreateOrder(ctx);

    if (order.items.length > 0) {
      await setState(ctx.userKey, 'awaiting_confirmation');
      return [
        t(ctx.userKey, 'greeting', ctx.pushName, ctx.merchant.name),
        t(ctx.userKey, 'existingItems'),
        getInvoiceSummary(ctx, order),
        buildConfirmationButtons(ctx),
      ];
    }

    await setState(ctx.userKey, 'awaiting_menu_collection_mode');
    return [
      t(ctx.userKey, 'greeting', ctx.pushName, ctx.merchant.name),
      buildMenuCollectionModeButtons(ctx),
    ];
  }

  // ─── Detect "done choosing" → show invoice ──────────
  if (isFinishedChoosing(trimmed)) {
    const order = getOrCreateOrder(ctx);
    if (order.items.length > 0) {
      await setState(ctx.userKey, 'awaiting_confirmation');
      return [
        getInvoiceSummary(ctx, order),
        buildConfirmationButtons(ctx),
      ];
    }
  }

  // ─── AI response ────────────────────────────────────
  return await callLLM(ctx, text, trimmed, null);
}

// ─── LLM avec contexte livraison active ─────────────────────────────────────
// Appelé uniquement quand une livraison est en cours ET que le message
// n'est pas un message random (sinon court-circuité avant).

async function handleWithDeliveryContext(ctx, text, trimmed, activeDelivery) {
  const lang = getUserLanguage(ctx.userKey);

  // Si le client veut annuler une commande en livraison
  if (trimmed.includes('annul') || trimmed.includes('cancel')) {
    return lang === 'en'
      ? 'Your order is already being prepared. Please contact the restaurant directly to cancel.'
      : 'Ta commande est déjà en préparation. Contacte directement le restaurant pour annuler.';
  }

  // Si le client veut commander autre chose
  const orderKeywords = ['commander', 'commande', 'order', 'acheter', 'buy', 'menu', 'carte', 'catalog'];
  if (orderKeywords.some((kw) => trimmed.includes(kw))) {
    return lang === 'en'
      ? "You already have an active order. You can place a new one once it's delivered :)"
      : 'Tu as déjà une commande en cours. Tu pourras en passer une nouvelle dès qu\'elle sera livrée :)';
  }

  // Si le client veut savoir où en est sa commande
  const statusKeywords = ['où', 'ou en est', 'when', 'combien de temps', 'how long', 'statut', 'status', 'encore', 'livraison', 'update', 'suivi'];
  if (statusKeywords.some((kw) => trimmed.includes(kw))) {
    const statusMessages = {
      preparing: lang === 'en' ? 'Your order is being prepared right now!' : 'Ta commande est en cours de préparation !',
      pending: lang === 'en' ? 'Your order has been received, we\'re getting it ready!' : 'Ta commande a été reçue, on s\'en occupe !',
      ready: lang === 'en' ? 'Your order is ready and waiting for the delivery driver!' : 'Ta commande est prête, on attend le livreur !',
      assigned: lang === 'en' ? 'A driver has been assigned to your order!' : 'Un livreur a été assigné à ta commande !',
      en_route: lang === 'en' ? 'The delivery driver is on the way to you!' : 'Le livreur est en route vers toi !',
      arrived: lang === 'en' ? 'The delivery driver has arrived!' : 'Le livreur est arrivé à ton adresse !',
      problem: lang === 'en' ? 'There\'s an issue with your delivery, someone will contact you shortly.' : 'Il y a un souci avec ta livraison, quelqu\'un va te contacter rapidement.',
    };
    return statusMessages[activeDelivery.status] || getOrderInProgressReply(ctx.userKey);
  }

  // Pour tout autre message, répondre avec le statut actuel sans appeler le LLM
  // Cela évite les débordements et les hallucinations du LLM
  const genericMessages = {
    preparing: lang === 'en'
      ? "Your order is being prepared! We'll notify you when it's on its way :)"
      : 'Ta commande est en cours de préparation ! On te prévient quand elle part :)',
    pending: lang === 'en'
      ? "We've received your order! Hang tight :)"
      : 'On a bien reçu ta commande ! Patiente un peu :)',
    ready: lang === 'en'
      ? "Your order is ready, waiting for the driver. Almost there!"
      : 'Ta commande est prête, on attend le livreur. C\'est bientôt !',
    assigned: lang === 'en'
      ? "A driver is picking up your order soon!"
      : 'Un livreur va bientôt récupérer ta commande !',
    en_route: lang === 'en'
      ? "Your order is on its way! We'll let you know when the driver arrives :)"
      : 'Ta commande est en route ! On te prévient quand le livreur arrive :)',
    arrived: lang === 'en'
      ? "The driver is at your door! Please go pick up your order."
      : 'Le livreur est arrivé ! Sors récupérer ta commande.',
    problem: lang === 'en'
      ? "We're aware of an issue with your delivery. Someone will contact you soon."
      : 'On est au courant du souci avec ta livraison. Quelqu\'un te contacte bientôt.',
  };

  return genericMessages[activeDelivery.status] || getOrderInProgressReply(ctx.userKey);
}

// ─── Appel LLM centralisé ────────────────────────────────────────────────────

async function callLLM(ctx, text, trimmed, activeDelivery) {
  const history = getHistory(ctx.userKey);
  history.push({ role: 'user', content: text });
  if (history.length > MAX_HISTORY) history.splice(0, history.length - MAX_HISTORY);

  const order = getOrCreateOrder(ctx);
  const orderContext = order.items.length > 0
    ? `\nPanier actuel: ${order.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')}`
    : '';

  // Injection du contexte livraison active dans le prompt système
  const deliveryContext = activeDelivery
    ? `\n\n⚠️ COMMANDE EN COURS DE LIVRAISON (#${activeDelivery.orderNumber}, statut: ${activeDelivery.status}).\nRègle absolue : ne propose AUCUN produit, AUCUN menu. Informe juste que la commande est en route.`
    : '';

  const lang = getUserLanguage(ctx.userKey);
  const langInstruction = lang === 'en'
    ? '\nIMPORTANT: The client speaks English. Reply in English only.'
    : '\nIMPORTANT: Le client parle français. Réponds en français.';

  const compactMenu = await require('./catalog').getCompactCatalog(ctx);
  const merchantInfo = `Restaurant: ${ctx.merchant.name}\nDescription: ${ctx.merchant.description || ''}\nMenu:\n${compactMenu}`;

  const systemPrompt = `Client: ${ctx.pushName}${langInstruction}\n${merchantInfo}${orderContext}${deliveryContext}`;

  try {
    const response = await chatWithLLM(history, systemPrompt);

    if (response.includes('[CANCEL]') && !activeDelivery) {
      clearOrder(ctx);
      await clearState(ctx.userKey);
      return t(ctx.userKey, 'cancelled');
    }

    // Si livraison active, on ignore toute balise de panier que le LLM aurait pu générer
    if (!activeDelivery) {
      const isDone = response.includes('[DONE]');
      const cartActions = parseCartActions(response);
      let itemsAdded = false;

      for (const action of cartActions) {
        if (action.type === 'add') {
          const result = await addItem(ctx, action.productId, action.quantity || 1);
          if (result.success) itemsAdded = true;
        } else if (action.type === 'remove') {
          const result = await removeItem(ctx, action.productId);
          if (result.success) itemsAdded = true;
        }
      }

      const showMenu = response.includes('[SHOW_MENU]');
      const cleanResponse = stripTags(response);
      history.push({ role: 'assistant', content: cleanResponse });

      const updatedOrder = getOrCreateOrder(ctx);

      if (showMenu) {
        return [cleanResponse, await getLocalizedCatalog(ctx)];
      }

      if (isDone || isFinishedChoosing(cleanResponse)) {
        if (updatedOrder.items.length > 0) {
          await setState(ctx.userKey, 'awaiting_confirmation');
          const msgs = [cleanResponse, getInvoiceSummary(ctx, updatedOrder), buildConfirmationButtons(ctx)];
          return msgs.filter((m) => typeof m !== 'string' || m.trim().length > 0);
        }
      }

      if (itemsAdded) {
        await setState(ctx.userKey, 'awaiting_confirmation');
        const msgs = [];
        if (cleanResponse.trim().length > 0) msgs.push(cleanResponse);
        msgs.push(getInvoiceSummary(ctx, updatedOrder));
        msgs.push(buildConfirmationButtons(ctx));
        return msgs;
      }

      return cleanResponse || 'Ok !';
    }

    // Livraison active : on nettoie la réponse et on la renvoie telle quelle
    const cleanResponse = stripTags(response);
    history.push({ role: 'assistant', content: cleanResponse });
    return cleanResponse || getOrderInProgressReply(ctx.userKey);

  } catch (error) {
    console.error('Erreur LLM:', error.message);
    return t(ctx.userKey, 'technicalError');
  }
}

// ─── Strip balises système de la réponse LLM ────────────────────────────────

function stripTags(response) {
  return response
    .replace(/\[ADD_TO_CART:\d+:\d+\]/g, '')
    .replace(/\[REMOVE_FROM_CART:\d+\]/g, '')
    .replace(/\[DONE\]/g, '')
    .replace(/\[CANCEL\]/g, '')
    .replace(/\[SHOW_MENU\]/g, '')
    .trim();
}

// ─── Localized catalog ──────────────────────────────────

async function getLocalizedCatalog(ctx) {
  const lang = getUserLanguage(ctx.userKey);
  const catalog = await getCatalogText(ctx, lang);

  return catalog
    .replace('*Notre carte*', t(ctx.userKey, 'catalogHeader'))
    .replace('Dis-moi ce qui te fait envie :)', t(ctx.userKey, 'catalogFooter'));
}

// ─── Invoice summary ────────────────────────────────────

function getInvoiceSummary(ctx, order, options = {}) {
  if (order.items.length === 0) {
    return t(ctx.userKey, 'cartEmpty');
  }

  const lang = getUserLanguage(ctx.userKey);
  const subtotalLabel = lang === 'en' ? 'Subtotal' : 'Sous-total';
  const deliveryLabel = lang === 'en' ? 'Delivery fees' : 'Frais de livraison';
  const totalLabel = lang === 'en' ? 'Total Price' : 'Prix Total';
  const cashLabel = lang === 'en' ? 'Cash on delivery' : 'Espèces à la livraison';
  const orderForLabel = lang === 'en' ? 'Order for' : 'Commande au nom de';

  let msg = `\`\`\`\n${t(ctx.userKey, 'orderSummary')}\n\n`;

  for (const item of order.items) {
    const subtotal = item.price * item.quantity;
    const itemName = lang === 'en' && item.name_en ? item.name_en : item.name;
    msg += `${item.quantity} x ${itemName} - ${formatPrice(subtotal)}\n`;
  }

  const subtotal = calculateTotal(order);
  const deliveryFee = options.deliveryFee || 0;
  const total = subtotal + deliveryFee;

  msg += `\n${subtotalLabel} :  ${formatPrice(subtotal)}`;

  if (deliveryFee > 0) {
    msg += `\n${deliveryLabel} : ${formatPrice(deliveryFee)}`;
  }

  msg += `\n\n${totalLabel} : ${formatPrice(total)}`;

  if (options.paymentMethod) {
    const pmLabel = options.paymentMethod === 'cash' ? cashLabel
      : options.paymentMethod === 'mtn' ? 'MTN MoMo'
      : 'Orange Money';
    msg += `\n${pmLabel}`;
  }

  if (options.address) {
    msg += `\n\nAdresse: ${options.address}`;
  }

  if (options.customerName) {
    msg += `\n${orderForLabel} ${options.customerName}`;
  }

  if (options.customerPhone) {
    msg += `\n📞 ${options.customerPhone}`;
  }

  msg += `\n\`\`\``;

  return msg;
}

// ─── Done detection (FR + EN) ───────────────────────────

function isFinishedChoosing(text) {
  const doneKeywords = [
    // French
    "c'est tout", "c'est bon", 'non merci', "non c'est bon",
    "rien d'autre", "pas d'autre", "c'est ok", 'je confirme',
    'confirmer', 'commander', 'je commande', 'valider', 'je valide',
    '#commander', '#confirmer', 'non', 'nope', 'nan', 'pas pour le moment',
    'ça ira', 'ca ira', 'juste ça', 'juste ca', 'ça suffit', 'ca suffit',
    // English
    "that's all", "that's it", 'no thanks', 'no thank you', 'nothing else',
    "i'm done", "i'm good", 'confirm', 'i confirm', 'just that',
    'no more', 'all good', 'done',
  ];
  return doneKeywords.some((kw) => text === kw || text.includes(kw));
}

function buildMenuCollectionModeButtons(ctx) {
  const lang = getUserLanguage(ctx.userKey);
  return {
    type: 'buttons',
    body: lang === 'en'
      ? 'Welcome! Before we show the menu, how would you like to receive your order?'
      : 'Bienvenue ! Avant de te montrer le menu, comment souhaites-tu récupérer ta commande ?',
    buttons: [
      { id: 'btn_menu_pickup', title: lang === 'en' ? '🏪 Pickup in store' : '🏪 En magasin' },
      { id: 'btn_menu_delivery', title: lang === 'en' ? '🛵 Delivery' : '🛵 Livraison' },
    ],
  };
}

function buildContinueShoppingButtons(ctx) {
  const lang = getUserLanguage(ctx.userKey);
  return {
    type: 'buttons',
    body: lang === 'en'
      ? 'Item added to your cart! What would you like to do next?'
      : 'Produit ajouté à ton panier ! Que souhaites-tu faire ?',
    buttons: [
      { id: 'btn_add_more', title: lang === 'en' ? 'Add another' : 'Autre chose' },
      { id: 'btn_finish_order', title: lang === 'en' ? 'Finish order' : 'Terminer' },
    ],
  };
}

// ─── Menu Flow Handlers ─────────────────────────────────

async function handleMenuCollectionModeChoice(ctx, trimmed) {
  let mode = null;
  if (trimmed === 'btn_menu_pickup' || trimmed.includes('magasin') || trimmed.includes('pickup') || trimmed.includes('sur place')) {
    mode = 'pickup';
  } else if (trimmed === 'btn_menu_delivery' || trimmed.includes('livraison') || trimmed.includes('delivery')) {
    mode = 'delivery';
  }

  if (mode) {
    await setState(ctx.userKey, 'llm_ordering', { collectionMode: mode });
    const lang = getUserLanguage(ctx.userKey);
    const instructions = lang === 'en' 
      ? "\n\n*Just reply with what you want to order!* (e.g. 'I want 2 burgers and 1 coke')" 
      : "\n\n*Dis-moi simplement ce que tu veux commander !* (ex: 'Je veux 2 burgers et un fanta')";
    
    return [
      await getLocalizedCatalog(ctx),
      instructions
    ];
  }
  
  return buildMenuCollectionModeButtons(ctx);
}

async function handleCatalogChoice(ctx, text, trimmed) {
  // If the user clicked a product from the list, it starts with prod_
  if (trimmed.startsWith('prod_')) {
    const productId = trimmed.replace('prod_', '');
    await addItem(ctx, productId, 1);
    
    await setState(ctx.userKey, 'awaiting_continue_shopping');
    return buildContinueShoppingButtons(ctx);
  }

  // Fallback to LLM if they typed something else
  const intent = await analyzeIntentWithLLM(trimmed);
  if (intent === 'CANCEL') {
    await clearState(ctx.userKey);
    return t(ctx.userKey, 'cancelled');
  }
  
  // If it's a random message, resend the catalog
  return await buildCatalogListMessage(ctx);
}

async function handleContinueShoppingChoice(ctx, trimmed) {
  if (trimmed === 'btn_add_more' || trimmed.includes('autre') || trimmed.includes('more')) {
    await setState(ctx.userKey, 'awaiting_category_choice');
    return await buildCatalogListMessage(ctx);
  }

  if (trimmed === 'btn_finish_order' || trimmed.includes('terminer') || trimmed.includes('finish') || isFinishedChoosing(trimmed)) {
    const order = getOrCreateOrder(ctx);
    if (order.items.length > 0) {
      // The collectionMode is still in state.data if they chose it earlier
      const state = await getState(ctx.userKey);
      await setState(ctx.userKey, 'awaiting_confirmation', { collectionMode: state.data.collectionMode });
      return [
        getInvoiceSummary(ctx, order),
        buildConfirmationButtons(ctx),
      ];
    }
  }

  return buildContinueShoppingButtons(ctx);
}

function buildConfirmationButtons(ctx) {
  const lang = getUserLanguage(ctx.userKey);
  return {
    type: 'buttons',
    body: lang === 'en'
      ? 'Would you like to confirm your order?'
      : 'Souhaites-tu confirmer ta commande ?',
    buttons: [
      { id: 'btn_confirm', title: lang === 'en' ? 'Confirm' : 'Confirmer' },
      { id: 'btn_modify', title: lang === 'en' ? 'Modify' : 'Modifier' },
      { id: 'btn_cancel', title: lang === 'en' ? 'Cancel' : 'Annuler' },
    ],
  };
}

function buildCollectionModeButtons(ctx) {
  const lang = getUserLanguage(ctx.userKey);
  return {
    type: 'buttons',
    body: lang === 'en'
      ? 'How would you like to get your order?'
      : 'Comment souhaites-tu récupérer ta commande ?',
    buttons: [
      { id: 'btn_pickup', title: lang === 'en' ? '🏪 Pickup' : '🏪 En magasin' },
      { id: 'btn_delivery', title: lang === 'en' ? '🛵 Delivery' : '🛵 Livraison' },
    ],
  };
}

function buildPaymentButtons(ctx) {
  const lang = getUserLanguage(ctx.userKey);
  return {
    type: 'buttons',
    body: lang === 'en'
      ? 'Choose your payment method:'
      : 'Choisis ton moyen de paiement :',
    buttons: [
      { id: 'btn_mtn', title: 'MTN MoMo' },
      { id: 'btn_orange', title: 'Orange Money' },
      { id: 'btn_cash', title: 'Cash' },
    ],
  };
}

async function buildZonesListMessage(ctx) {
  const lang = getUserLanguage(ctx.userKey);
  const zones = await getDeliveryZones(ctx);

  // Group zones by quarter
  const groups = {};
  zones.forEach((z, i) => {
    const q = z.quarter || 'Général';
    if (!groups[q]) groups[q] = [];
    groups[q].push({ ...z, index: i }); // Keep original index for selection matching
  });

  const sections = Object.keys(groups).map(quarter => ({
    title: quarter.substring(0, 24), // Meta limit 24 chars
    rows: groups[quarter].map(z => ({
      id: `zone_${z.index}`,
      title: z.name.substring(0, 24), // Meta limit 24 chars
      description: `${formatPrice(z.price)}`,
    }))
  }));

  return {
    type: 'list',
    body: lang === 'en'
      ? 'Select your delivery zone/sector:'
      : 'Sélectionne ton secteur de livraison :',
    buttonText: lang === 'en' ? 'Zones' : 'Quartiers',
    sections: sections.slice(0, 10), // Meta limit 10 sections
  };
}

// ─── Confirmation ───────────────────────────────────────

async function handleConfirmationChoice(ctx, trimmed) {
  // Button reply IDs
  if (trimmed === 'btn_confirm' || trimmed.includes('confirme') || trimmed.includes('confirm')) {
    const state = await getState(ctx.userKey);
    const collectionMode = state.data.collectionMode;

    if (collectionMode) {
      await setState(ctx.userKey, 'awaiting_payment_method', { collectionMode });
      return buildPaymentButtons(ctx);
    } else {
      await setState(ctx.userKey, 'awaiting_collection_mode');
      return buildCollectionModeButtons(ctx);
    }
  }

  if (trimmed === 'btn_modify' || trimmed.includes('modif') || trimmed.includes('change') || trimmed.includes('edit')) {
    await clearState(ctx.userKey);
    return t(ctx.userKey, 'modifyOk');
  }

  if (trimmed === 'btn_cancel' || trimmed.includes('annul') || trimmed.includes('cancel')) {
    clearOrder(ctx);
    await clearState(ctx.userKey);
    return t(ctx.userKey, 'cancelled');
  }

  return buildConfirmationButtons(ctx);
}

// ─── Collection Mode ────────────────────────────────────

async function handleCollectionModeChoice(ctx, trimmed) {
  if (trimmed === 'btn_pickup' || trimmed.includes('magasin') || trimmed.includes('pickup') || trimmed.includes('sur place')) {
    // Pickup: skip zone/address, go directly to payment
    await setState(ctx.userKey, 'awaiting_payment_method', { collectionMode: 'pickup' });
    return buildPaymentButtons(ctx);
  }

  if (trimmed === 'btn_delivery' || trimmed.includes('livraison') || trimmed.includes('delivery')) {
    await setState(ctx.userKey, 'awaiting_payment_method', { collectionMode: 'delivery' });
    return buildPaymentButtons(ctx);
  }

  return buildCollectionModeButtons(ctx);
}

// ─── Payment ────────────────────────────────────────────

async function handlePaymentMethodChoice(ctx, trimmed) {
  const state = await getState(ctx.userKey);
  const collectionMode = state.data.collectionMode || 'delivery';

  if (trimmed === 'btn_mtn' || trimmed === '1' || trimmed.includes('mtn') || trimmed.includes('momo')) {
    if (collectionMode === 'pickup') {
      await setState(ctx.userKey, 'awaiting_phone', { paymentMethod: 'mtn', collectionMode });
    } else {
      await setState(ctx.userKey, 'awaiting_phone', { paymentMethod: 'mtn', collectionMode });
    }
    return t(ctx.userKey, 'mtnSelected');
  }

  if (trimmed === 'btn_orange' || trimmed === '2' || trimmed.includes('orange')) {
    await setState(ctx.userKey, 'awaiting_phone', { paymentMethod: 'orange', collectionMode });
    return t(ctx.userKey, 'orangeSelected');
  }

  if (trimmed === 'btn_cash' || trimmed === '3' || trimmed.includes('espèce') || trimmed.includes('espece') || trimmed.includes('cash')) {
    if (collectionMode === 'pickup') {
      // Pickup + Cash: finalize directly
      return await finalizePickupOrder(ctx, 'cash');
    }
    await setState(ctx.userKey, 'awaiting_zone', { paymentMethod: 'cash', collectionMode });
    return await buildZonesListMessage(ctx);
  }

  const intent = await analyzeIntentWithLLM(trimmed);
  if (intent === 'QUESTION') {
    await clearState(ctx.userKey);
    return await callLLM(ctx, trimmed, trimmed, null);
  }
  if (intent === 'CANCEL') {
    await clearState(ctx.userKey);
    return t(ctx.userKey, 'cancelled');
  }
  return buildPaymentButtons(ctx);
}

async function handlePhoneInput(ctx, trimmed) {
  const phone = trimmed.replace(/\s/g, '');

  if (!/^(\+?237)?0?[6-9]\d{7,8}$/.test(phone) && !/^[6-9]\d{7,8}$/.test(phone)) {
    const intent = await analyzeIntentWithLLM(trimmed);
    if (intent === 'QUESTION') {
      await clearState(ctx.userKey);
      return await callLLM(ctx, trimmed, trimmed, null);
    }
    if (intent === 'CANCEL') {
      await clearState(ctx.userKey);
      return t(ctx.userKey, 'cancelled');
    }
    return t(ctx.userKey, 'invalidPhone');
  }

  const formattedPhone = formatPhoneNumber(phone);
  const state = await getState(ctx.userKey);
  const collectionMode = state.data.collectionMode || 'delivery';

  if (collectionMode === 'pickup') {
    // Pickup + mobile money: finalize directly
    return await finalizePickupMomoOrder(ctx, state.data.paymentMethod, formattedPhone);
  }

  await setState(ctx.userKey, 'awaiting_zone', { paymentMethod: state.data.paymentMethod, customerPhone: formattedPhone, collectionMode });
  return [
    `${formattedPhone}`,
    await buildZonesListMessage(ctx),
  ];
}

async function handleZoneChoice(ctx, text, trimmed) {
  const zones = await getDeliveryZones(ctx);
  let zone = null;

  // Match by list reply ID (zone_0, zone_1, etc.)
  if (trimmed.startsWith('zone_')) {
    const index = parseInt(trimmed.replace('zone_', ''));
    zone = zones[index];
  }

  // Fallback: match by number
  if (!zone) {
    const index = parseInt(trimmed) - 1;
    zone = zones[index];
  }

  // Fallback: match by name
  if (!zone) {
    zone = zones.find(z => z.name.toLowerCase().includes(trimmed));
  }

  if (!zone) {
    const intent = await analyzeIntentWithLLM(trimmed);
    if (intent === 'QUESTION') {
      await clearState(ctx.userKey);
      return await callLLM(ctx, text, trimmed, null);
    }
    if (intent === 'CANCEL') {
      await clearState(ctx.userKey);
      return t(ctx.userKey, 'cancelled');
    }
    return t(ctx.userKey, 'invalidZone');
  }

  await setState(ctx.userKey, 'awaiting_address', { deliveryZoneId: zone.id, deliveryFee: zone.price });

  const lang = getUserLanguage(ctx.userKey);
  return lang === 'en'
    ? 'Now give an exact landmark for the driver:'
    : 'Indique un repère exact pour le livreur (ex: Carrefour, Boulangerie...) :';
}

async function handleAddressInput(ctx, text) {
  const address = text.trim();
  const trimmed = address.toLowerCase();

  if (address.length < 3) {
    const intent = await analyzeIntentWithLLM(trimmed);
    if (intent === 'QUESTION') {
      await clearState(ctx.userKey);
      return await callLLM(ctx, text, trimmed, null);
    }
    if (intent === 'CANCEL') {
      await clearState(ctx.userKey);
      return t(ctx.userKey, 'cancelled');
    }
    return t(ctx.userKey, 'addressTooShort');
  }

  const state = await getState(ctx.userKey);
  const paymentMethod = state.data.paymentMethod;
  const customerPhone = state.data.customerPhone;
  const deliveryFee = state.data.deliveryFee || 0;

  const order = await finalizeOrder(ctx, paymentMethod, customerPhone, address, ctx.pushName, deliveryFee);
  const total = calculateTotal(order) + deliveryFee;

  // ── Cash ─────────────────────────────────────────────
  if (paymentMethod === 'cash') {
    await registerDelivery(order);
    await clearState(ctx.userKey);
    await notifyMerchant(order, ctx.pushName);
    clearOrder(ctx);

    return [
      t(ctx.userKey, 'orderConfirmed', order.orderNumber),
      getInvoiceSummary(ctx, order, {
        paymentMethod,
        address,
        customerName: ctx.pushName,
        customerPhone,
        deliveryFee,
      }),
      t(ctx.userKey, 'willNotify'),
    ];
  }

  // ── Mobile Money ─────────────────────────────────────
  await setState(ctx.userKey, 'awaiting_payment_confirmation');
  const channel = getChannelCode(paymentMethod);
  const paymentReference = `${order.orderNumber}-${Date.now()}`;

  const initResult = await initializePayment({
    amount: total,
    reference: paymentReference,
    description: `Commande ${order.orderNumber}`,
    phone: customerPhone,
  }, ctx.merchant);

  if (!initResult.success) {
    await setState(ctx.userKey, 'awaiting_payment_method');
    return t(ctx.userKey, 'paymentError', initResult.error);
  }

  await setPaymentReference(order, initResult.reference);

  const processResult = await processPayment(initResult.reference, channel, customerPhone, ctx.merchant);
  if (!processResult.success) {
    await setState(ctx.userKey, 'awaiting_payment_method');
    return t(ctx.userKey, 'paymentError', processResult.error);
  }

  onPaymentConfirmed(initResult.reference, async (confirmed) => {
    await clearState(ctx.userKey);
    if (confirmed) {
      await registerDelivery(order);
      await sendMessages(ctx.sender, [
        t(ctx.userKey, 'paymentReceived'),
        t(ctx.userKey, 'orderInPreparation', order.orderNumber, formatPrice(total)),
      ], ctx.merchant);
      await notifyMerchant(order, ctx.pushName);
      clearOrder(ctx);
    } else {
      await setState(ctx.userKey, 'awaiting_payment_method');
      await sendMessages(ctx.sender, [t(ctx.userKey, 'paymentFailed')], ctx.merchant);
    }
  });

  startPaymentPolling(ctx, initResult.reference, order, ctx.pushName, total);

  const methodName = paymentMethod === 'mtn' ? 'MTN MoMo' : 'Orange Money';
  return [
    t(ctx.userKey, 'paymentInProgress', methodName),
    t(ctx.userKey, 'enterPin', formatPrice(total)),
    t(ctx.userKey, 'noNotification'),
  ];
}

// ─── Polling ────────────────────────────────────────────

function startPaymentPolling(ctx, reference, order, pushName, total) {
  let attempts = 0;
  const interval = setInterval(async () => {
    attempts++;
    const result = await checkPaymentStatus(reference, ctx.merchant);

    if (result.success && result.status === 'complete') {
      clearInterval(interval);
      const st = await getState(ctx.userKey);
      if (st.step === 'awaiting_payment_confirmation') {
        await registerDelivery(order);
        await clearState(ctx.userKey);
        await notifyMerchant(order, pushName);
        await sendMessages(ctx.sender, [
          t(ctx.userKey, 'paymentReceived'),
          t(ctx.userKey, 'orderInPreparation', order.orderNumber, formatPrice(total)),
        ], ctx.merchant);
        clearOrder(ctx);
      }
    }

    if (result.success && result.status === 'failed') {
      clearInterval(interval);
      await setState(ctx.userKey, 'awaiting_payment_method');
      await sendMessages(ctx.sender, [t(ctx.userKey, 'paymentFailed')], ctx.merchant);
    }

    if (attempts >= 12) clearInterval(interval);
  }, 10000);
}

// ─── Merchant ───────────────────────────────────────────

async function handleMerchantCommand(ctx, text, trimmed) {
  if (trimmed.includes('prêt') || trimmed.includes('pret') || trimmed.includes('ready')) {
    const ref = extractOrderRef(text);

    if (!ref) return 'Précise le numéro de commande. Ex : prêt 42';
    const delivery = getDelivery(ctx.merchant, ref);
    if (!delivery) return `Commande #${ref} introuvable.`;

    await updateDeliveryStatus(ctx.merchant, delivery.orderNumber, 'ready');
    await notifyClient(delivery.clientJid, t(delivery.clientKey || ctx.userKey, 'deliveryReady'), ctx.merchant);

    const driver = ctx.merchant.drivers?.[0];
    if (driver?.phone && !delivery.driverPhone) {
      await assignDriver(ctx.merchant, delivery.orderNumber, driver.name || 'Le livreur', driver.phone, driver.phone);
      await notifyDriver(delivery);
      return `#${delivery.orderNumber} prête, client et livreur prévenus.`;
    }

    return `#${delivery.orderNumber} prête, client prévenu (aucun livreur configuré).`;
  }

  if (trimmed === 'liste' || trimmed === 'commandes' || trimmed === 'actives') {
    const all = getAllDeliveries(ctx.merchant);
    if (all.length === 0) return 'Aucune commande active en ce moment.';

    let msg = '📋 *Commandes Actives*\n\n';
    all.forEach((d) => {
      msg += `*#${d.orderNumber}* - ${d.status}\n`;
      msg += `Client: ${d.clientName}${d.clientPhone ? ` (${d.clientPhone})` : ''}\n`;
      msg += `Livreur: ${d.driverName || 'Non assigné'}\n`;
      msg += `Total: ${d.total.toLocaleString('fr-FR')} FCFA\n\n`;
    });
    return msg.trim();
  }

  if (trimmed.includes('livreur') || trimmed.includes('driver')) {
    const ref = extractOrderRef(text);

    if (!ref) return 'Précise le numéro de commande. Ex : livreur 42';
    const delivery = getDelivery(ctx.merchant, ref);
    if (!delivery) return `Commande #${ref} introuvable.`;

    let textAfterLivreur = text.substring(text.toLowerCase().indexOf('livreur') + 7).trim();
    textAfterLivreur = textAfterLivreur.replace(new RegExp(ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '').trim();
    const nameMatch = textAfterLivreur.replace(/\b\d+\b/g, '').trim();

    let selectedDriver = ctx.merchant.drivers?.[0];
    if (nameMatch) {
      const idx = parseInt(nameMatch);
      if (!isNaN(idx) && ctx.merchant.drivers?.[idx - 1]) {
        selectedDriver = ctx.merchant.drivers[idx - 1];
      } else {
        const found = ctx.merchant.drivers?.find((d) => d.name.toLowerCase().includes(nameMatch.toLowerCase()));
        if (found) selectedDriver = found;
      }
    }

    if (!selectedDriver) {
      if (!ctx.merchant.drivers || ctx.merchant.drivers.length === 0) return 'Aucun livreur configuré.';
      return `Livreur "${nameMatch}" non trouvé. Liste des livreurs :\n`
        + ctx.merchant.drivers.map((d, i) => `${i + 1}. ${d.name}`).join('\n');
    }

    const driverName = selectedDriver.name || 'Le livreur';
    const driverPhone = normalizePhone(selectedDriver.phone);

    await assignDriver(ctx.merchant, delivery.orderNumber, driverName, driverPhone, driverPhone);
    await notifyClient(delivery.clientJid || delivery.clientPhone || ctx.sender, t(delivery.clientKey || ctx.userKey, 'deliveryAssigned', driverName), ctx.merchant);
    if (driverPhone) await notifyDriver(delivery);
    return `${driverName} assigné à #${delivery.orderNumber}.`;
  }

  return null;
}

// ─── Driver ─────────────────────────────────────────────

async function handleDriverMessage(ctx, text, trimmed) {
  const cmds = ['pris', 'go', 'parti', 'arrivé', 'arrive', 'ici', 'la', 'livré', 'livre', 'done', 'fait', 'problème', 'probleme', 'souci', 'pb', 'liste', 'list'];
  if (!cmds.includes(trimmed.split(/\s+/)[0])) return null;

  const result = await handleDriverCommand(ctx.sender, text, ctx.merchant);
  if (result.clientNotification && result.delivery) {
    const d = result.delivery;
    const clientJid = d.clientJid || d.clientPhone;
    const clientKey = d.clientKey || getConversationKey(ctx.merchant, clientJid);
    const driverName = d.driverName || 'Le livreur';

    let msg;
    switch (d.status) {
      case 'en_route': msg = t(clientKey, 'deliveryEnRoute', driverName); break;
      case 'arrived': msg = t(clientKey, 'deliveryArrived', driverName); break;
      case 'delivered': msg = t(clientKey, 'deliveryDone'); break;
      case 'problem': msg = t(clientKey, 'deliveryProblem'); break;
      default: msg = result.clientNotification;
    }
    await notifyClient(clientJid, msg, ctx.merchant);
  }
  if (result.notifyMerchant && result.delivery) {
    const { notifyMerchantText } = require('./notify');
    if (result.delivery.status === 'delivered') {
      await notifyMerchantText(`La commande #${result.delivery.orderNumber} a bien été livrée par le livreur au client.`, ctx.merchant);
    } else {
      await notifyMerchantText(`Problème livreur signalé pour #${result.delivery.orderNumber}.`, ctx.merchant);
    }
  }
  return result.response;
}

// ─── Helpers ────────────────────────────────────────────

function parseCartActions(response) {
  const actions = [];
  const addRegex = /\[ADD_TO_CART:(\d+):(\d+)\]/g;
  let match;
  while ((match = addRegex.exec(response)) !== null) {
    actions.push({ type: 'add', productId: parseInt(match[1]), quantity: parseInt(match[2]) });
  }
  const removeRegex = /\[REMOVE_FROM_CART:(\d+)\]/g;
  while ((match = removeRegex.exec(response)) !== null) {
    actions.push({ type: 'remove', productId: parseInt(match[1]) });
  }
  return actions;
}

async function getDeliveryZones(ctx) {
  if (isDbEnabled() && ctx.merchantId !== 'default') {
    const result = await query(
      `SELECT id, zone_number, quarter, name, price
       FROM delivery_zones
       WHERE merchant_id = $1 AND is_active = TRUE
       ORDER BY quarter ASC, sort_order ASC, name ASC`,
      [ctx.merchantId],
    );
    if (result.rows.length > 0) return result.rows;
  }

  // Add dummy quarter to fallback zones if missing
  return fallbackZones.map(z => ({ ...z, quarter: z.quarter || 'Général' }));
}

async function getZonesList(ctx) {
  return await buildZonesListMessage(ctx);
}

// ─── Pickup finalization ────────────────────────────────

async function finalizePickupOrder(ctx, paymentMethod) {
  const order = await finalizeOrder(ctx, paymentMethod, null, 'En magasin', ctx.pushName, 0);
  await registerDelivery(order);
  await clearState(ctx.userKey);
  await notifyMerchant(order, ctx.pushName);
  clearOrder(ctx);

  const lang = getUserLanguage(ctx.userKey);
  return [
    t(ctx.userKey, 'orderConfirmed', order.orderNumber),
    getInvoiceSummary(ctx, order, {
      paymentMethod,
      address: lang === 'en' ? '🏪 Pickup in store' : '🏪 Retrait en magasin',
      customerName: ctx.pushName,
      deliveryFee: 0,
    }),
    lang === 'en' ? 'Your order will be ready shortly! 🎉' : 'Ta commande sera prête sous peu ! 🎉',
  ];
}

async function finalizePickupMomoOrder(ctx, paymentMethod, phone) {
  const order = await finalizeOrder(ctx, paymentMethod, phone, 'En magasin', ctx.pushName, 0);
  const total = calculateTotal(order);

  await setState(ctx.userKey, 'awaiting_payment_confirmation');
  const channel = getChannelCode(paymentMethod);
  const paymentReference = `${order.orderNumber}-${Date.now()}`;

  const initResult = await initializePayment({
    amount: total,
    reference: paymentReference,
    description: `Commande ${order.orderNumber}`,
    phone,
  }, ctx.merchant);

  if (!initResult.success) {
    await setState(ctx.userKey, 'awaiting_payment_method');
    return t(ctx.userKey, 'paymentError', initResult.error);
  }

  await setPaymentReference(order, initResult.reference);

  const processResult = await processPayment(initResult.reference, channel, phone, ctx.merchant);
  if (!processResult.success) {
    await setState(ctx.userKey, 'awaiting_payment_method');
    return t(ctx.userKey, 'paymentError', processResult.error);
  }

  onPaymentConfirmed(initResult.reference, async (confirmed) => {
    await clearState(ctx.userKey);
    if (confirmed) {
      await registerDelivery(order);
      await sendMessages(ctx.sender, [
        t(ctx.userKey, 'paymentReceived'),
        t(ctx.userKey, 'orderInPreparation', order.orderNumber, formatPrice(total)),
      ], ctx.merchant);
      await notifyMerchant(order, ctx.pushName);
      clearOrder(ctx);
    } else {
      await setState(ctx.userKey, 'awaiting_payment_method');
      await sendMessages(ctx.sender, [t(ctx.userKey, 'paymentFailed')], ctx.merchant);
    }
  });

  startPaymentPolling(ctx, initResult.reference, order, ctx.pushName, total);

  const methodName = paymentMethod === 'mtn' ? 'MTN MoMo' : 'Orange Money';
  return [
    t(ctx.userKey, 'paymentInProgress', methodName),
    t(ctx.userKey, 'enterPin', formatPrice(total)),
    t(ctx.userKey, 'noNotification'),
  ];
}

function extractOrderRef(text) {
  const fullMatch = text.match(/\bcmd-[a-z0-9-]+\b/i);
  if (fullMatch) return fullMatch[0].toUpperCase();
  const numMatch = text.match(/\b(\d+)\b/);
  return numMatch ? numMatch[1] : null;
}

module.exports = { handleMessage };