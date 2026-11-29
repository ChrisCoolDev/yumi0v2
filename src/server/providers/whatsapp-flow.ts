import { and, eq } from 'drizzle-orm'
import { schema, type Database } from '@/db'
import type { AppEnv } from '@/lib/env'
import { verifyFlowToken } from '@/lib/flow-crypto'
import { formatItemModifiersText } from '@/lib/product-options'
import {
  addCartItem,
  getCartWithItems,
  removeCartItemById,
  type CartSnapshot,
} from '../bot/cart'
import {
  findActiveProductByNumber,
  loadMerchantCatalog,
  type CatalogCategory,
  type CatalogProduct,
  type MerchantCatalog,
} from '../bot/catalog'
import { formatPrice, type Lang } from '../bot/i18n'

// 1x1 transparent-like white PNG Base64 fallback for Flow Image schema completeness
const FALLBACK_TINY_IMAGE_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='

export interface FlowNavItem {
  id: string
  'main-content': {
    title: string
    description?: string
    metadata?: string
  }
  start?: {
    image: string
    'alt-text': string
  }
  end?: {
    title: string
  }
  badge?: string
}

function clampText(value: string, maxLen: number): string {
  const cleaned = value.replace(/\s+/g, ' ').trim()
  if (!cleaned) return ''
  if (cleaned.length <= maxLen) return cleaned
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`
}

/**
 * Formats prices compactly so they always respect Meta `NavigationList.end.title` (<= 10 chars).
 */
export function formatCompactFlowPrice(amount: number, currency = 'FCFA'): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0
  const shortCurr =
    currency.toUpperCase() === 'FCFA' || currency.toUpperCase() === 'XAF'
      ? 'F'
      : clampText(currency, 4)

  if (safe >= 1_000_000) {
    const millions = (safe / 1_000_000).toFixed(1).replace(/\.0$/, '')
    return clampText(`${millions}M ${shortCurr}`, 10)
  }

  const spaced = safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  const candidate = `${spaced} ${shortCurr}`
  if (candidate.length <= 10) return candidate

  const compact = `${safe}${shortCurr}`
  return clampText(compact, 10)
}

/**
 * Meta-compliant WhatsApp Flow JSON v7.0 (Data API v3.0) with 4 screens:
 * CATEGORIES -> PRODUCTS -> PRODUCT_DETAIL -> CART.
 */
export function getMenuFlowJsonDefinition(): Record<string, unknown> {
  return {
    version: '7.0',
    data_api_version: '3.0',
    routing_model: {
      CATEGORIES: ['PRODUCTS', 'CART'],
      PRODUCTS: ['PRODUCT_DETAIL', 'CATEGORIES'],
      PRODUCT_DETAIL: ['CATEGORIES'],
      CART: ['CATEGORIES'],
    },
    screens: [
      {
        id: 'CATEGORIES',
        title: 'Menu',
        terminal: false,
        refresh_on_back: true,
        data: {
          header_title: { type: 'string', __example__: 'Notre carte' },
          header_subtitle: { type: 'string', __example__: 'Choisis une catégorie' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                'main-content': {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    description: { type: 'string' },
                    metadata: { type: 'string' },
                  },
                },
                badge: { type: 'string' },
              },
            },
            __example__: [
              {
                id: 'cat_1',
                'main-content': {
                  title: 'Plats principaux',
                  description: '5 articles',
                },
              },
              {
                id: 'cat_2',
                'main-content': {
                  title: 'Boissons',
                  description: '4 articles',
                },
              },
            ],
          },
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            {
              type: 'NavigationList',
              name: 'cat_nav',
              label: '${data.header_title}',
              description: '${data.header_subtitle}',
              'list-items': '${data.items}',
              'on-click-action': {
                name: 'data_exchange',
                payload: {
                  action: 'select_category',
                  selected_id: '${form.cat_nav}',
                },
              },
            },
          ],
        },
      },
      {
        id: 'PRODUCTS',
        title: 'Articles',
        terminal: false,
        data: {
          category_title: { type: 'string', __example__: 'Plats' },
          category_subtitle: { type: 'string', __example__: 'Que veux-tu ajouter ?' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                'main-content': {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    description: { type: 'string' },
                    metadata: { type: 'string' },
                  },
                },
                end: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                  },
                },
              },
            },
            __example__: [
              {
                id: 'prod_1',
                'main-content': {
                  title: 'Poulet DG',
                  description: 'Plantains & légumes',
                },
                end: { title: '4 500 F' },
              },
              {
                id: '__back_categories__',
                'main-content': {
                  title: 'Retour catégories',
                  description: 'Voir tout le menu',
                },
              },
            ],
          },
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            {
              type: 'NavigationList',
              name: 'prod_nav',
              label: '${data.category_title}',
              description: '${data.category_subtitle}',
              'list-items': '${data.items}',
              'on-click-action': {
                name: 'data_exchange',
                payload: {
                  action: 'select_product',
                  selected_id: '${form.prod_nav}',
                },
              },
            },
          ],
        },
      },
      {
        id: 'PRODUCT_DETAIL',
        title: 'Détail du produit',
        terminal: false,
        data: {
          product_number: { type: 'string', __example__: '1' },
          product_name: { type: 'string', __example__: 'Poulet DG' },
          product_price: { type: 'string', __example__: '4 500 FCFA' },
          has_description: { type: 'boolean', __example__: true },
          product_description: { type: 'string', __example__: 'Poulet sauté aux plantains mûrs' },
          has_image: { type: 'boolean', __example__: false },
          product_image: { type: 'string', __example__: FALLBACK_TINY_IMAGE_BASE64 },
          has_error: { type: 'boolean', __example__: false },
          error_message: { type: 'string', __example__: 'Merci de choisir une option.' },
          qty_label: { type: 'string', __example__: 'Quantité' },
          note_label: { type: 'string', __example__: 'Note cuisine (ex: sans piment)' },
          submit_label: { type: 'string', __example__: 'Ajouter au panier' },
          has_opt_1: { type: 'boolean', __example__: false },
          opt_1_title: { type: 'string', __example__: 'Accompagnement' },
          opt_1_choices: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
              },
            },
            __example__: [{ id: 'c1', title: 'Plantains' }],
          },
          has_opt_2: { type: 'boolean', __example__: false },
          opt_2_title: { type: 'string', __example__: 'Sauce' },
          opt_2_choices: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
              },
            },
            __example__: [{ id: 'c2', title: 'Sauce BBQ' }],
          },
          has_opt_3: { type: 'boolean', __example__: false },
          opt_3_title: { type: 'string', __example__: 'Supplément' },
          opt_3_choices: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
              },
            },
            __example__: [{ id: 'c3', title: 'Fromage (+500 F)' }],
          },
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            {
              type: 'Form',
              name: 'product_form',
              children: [
                {
                  type: 'If',
                  condition: '${data.has_image}',
                  then: [
                    {
                      type: 'Image',
                      src: '${data.product_image}',
                      height: 160,
                      'scale-type': 'contain',
                    },
                  ],
                },
                {
                  type: 'TextHeading',
                  text: '${data.product_name}',
                },
                {
                  type: 'TextSubheading',
                  text: '${data.product_price}',
                },
                {
                  type: 'If',
                  condition: '${data.has_description}',
                  then: [
                    {
                      type: 'TextBody',
                      text: '${data.product_description}',
                    },
                  ],
                },
                {
                  type: 'If',
                  condition: '${data.has_error}',
                  then: [
                    {
                      type: 'TextCaption',
                      text: '${data.error_message}',
                    },
                  ],
                },
                {
                  type: 'TextInput',
                  name: 'quantity',
                  label: '${data.qty_label}',
                  'input-type': 'number',
                  'init-value': '1',
                  required: true,
                },
                {
                  type: 'If',
                  condition: '${data.has_opt_1}',
                  then: [
                    {
                      type: 'RadioButtonsGroup',
                      name: 'opt_1',
                      label: '${data.opt_1_title}',
                      'data-source': '${data.opt_1_choices}',
                      required: false,
                    },
                  ],
                },
                {
                  type: 'If',
                  condition: '${data.has_opt_2}',
                  then: [
                    {
                      type: 'RadioButtonsGroup',
                      name: 'opt_2',
                      label: '${data.opt_2_title}',
                      'data-source': '${data.opt_2_choices}',
                      required: false,
                    },
                  ],
                },
                {
                  type: 'If',
                  condition: '${data.has_opt_3}',
                  then: [
                    {
                      type: 'RadioButtonsGroup',
                      name: 'opt_3',
                      label: '${data.opt_3_title}',
                      'data-source': '${data.opt_3_choices}',
                      required: false,
                    },
                  ],
                },
                {
                  type: 'TextInput',
                  name: 'note',
                  label: '${data.note_label}',
                  required: false,
                },
                {
                  type: 'Footer',
                  label: '${data.submit_label}',
                  'on-click-action': {
                    name: 'data_exchange',
                    payload: {
                      action: 'add_to_cart',
                      product_number: '${data.product_number}',
                      quantity: '${form.quantity}',
                      opt_1: '${form.opt_1}',
                      opt_2: '${form.opt_2}',
                      opt_3: '${form.opt_3}',
                      note: '${form.note}',
                    },
                  },
                },
              ],
            },
          ],
        },
      },
      {
        id: 'CART',
        title: 'Ma commande',
        terminal: true,
        data: {
          cart_title: { type: 'string', __example__: 'Votre panier' },
          cart_summary: { type: 'string', __example__: '1x Poulet DG — 4 500 FCFA' },
          has_items: { type: 'boolean', __example__: true },
          remove_label: { type: 'string', __example__: 'Retirer un article' },
          removable_items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
              },
            },
            __example__: [{ id: 'item_1', title: 'Poulet DG × 1' }],
          },
          checkout_label: { type: 'string', __example__: 'Enregistrer ma commande' },
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            {
              type: 'Form',
              name: 'cart_form',
              children: [
                {
                  type: 'TextHeading',
                  text: '${data.cart_title}',
                },
                {
                  type: 'TextBody',
                  text: '${data.cart_summary}',
                },
                {
                  type: 'If',
                  condition: '${data.has_items}',
                  then: [
                    {
                      type: 'Dropdown',
                      name: 'remove_item_id',
                      label: '${data.remove_label}',
                      'data-source': '${data.removable_items}',
                      required: false,
                      'on-select-action': {
                        name: 'data_exchange',
                        payload: {
                          action: 'remove_cart_item',
                          item_id: '${form.remove_item_id}',
                        },
                      },
                    },
                  ],
                },
                {
                  type: 'Footer',
                  label: '${data.checkout_label}',
                  'on-click-action': {
                    name: 'data_exchange',
                    payload: {
                      action: 'checkout',
                    },
                  },
                },
              ],
            },
          ],
        },
      },
    ],
  }
}

export function buildCategoriesScreenData(params: {
  merchantName: string
  catalog: MerchantCatalog
  cart: CartSnapshot
  currency: string
  lang: Lang
}): Record<string, unknown> {
  const { merchantName, catalog, cart, currency, lang } = params
  const countByCat = new Map<string, number>()
  for (const p of catalog.products) {
    countByCat.set(p.categoryId, (countByCat.get(p.categoryId) ?? 0) + 1)
  }

  const totalQty = cart.items.reduce((sum, item) => sum + item.quantity, 0)
  const items: FlowNavItem[] = []

  if (totalQty > 0) {
    const badgeLabel =
      lang === 'en'
        ? `${totalQty} item${totalQty > 1 ? 's' : ''}`
        : `${totalQty} produit${totalQty > 1 ? 's' : ''}`

    items.push({
      id: '__cart__',
      'main-content': {
        title: clampText(lang === 'en' ? 'My order' : 'Ma commande', 30),
        description: clampText(formatCompactFlowPrice(cart.subtotal, currency), 20),
        metadata: clampText(
          lang === 'en' ? 'Review or remove items' : 'Consulter et modifier mon panier',
          80,
        ),
      },
      badge: clampText(badgeLabel, 15),
    })
  }

  const nonEmptyCategories = catalog.categories.filter((c) => (countByCat.get(c.id) ?? 0) > 0)
  const maxMiddle = totalQty > 0 ? 18 : 19

  for (const cat of nonEmptyCategories.slice(0, maxMiddle)) {
    const catName = lang === 'en' && cat.nameEn?.trim() ? cat.nameEn.trim() : cat.name
    const count = countByCat.get(cat.id) ?? 0
    const navItem: FlowNavItem = {
      id: `cat_${cat.id}`,
      'main-content': {
        title: clampText(catName, 30),
        description: clampText(
          lang === 'en' ? `${count} item(s)` : `${count} article${count > 1 ? 's' : ''}`,
          20,
        ),
      },
    }
    if (cat.imageThumbBase64?.trim()) {
      navItem.start = {
        image: cat.imageThumbBase64.trim(),
        'alt-text': clampText(catName, 30),
      }
    }
    items.push(navItem)
  }

  if (totalQty > 0) {
    items.push({
      id: '__submit__',
      'main-content': {
        title: clampText(
          lang === 'en' ? 'Save my order' : 'Enregistrer ma commande',
          30,
        ),
        description: clampText(formatCompactFlowPrice(cart.subtotal, currency), 20),
        metadata: clampText(
          lang === 'en' ? 'Confirm items & proceed to checkout' : 'Valider et passer au paiement',
          80,
        ),
      },
    })
  } else if (items.length < 2) {
    items.push({
      id: '__all__',
      'main-content': {
        title: clampText(lang === 'en' ? 'All products' : 'Tous les produits', 30),
        description: clampText(`${catalog.products.length} article(s)`, 20),
      },
    })
  }

  return {
    header_title: clampText(merchantName, 30),
    header_subtitle: clampText(
      lang === 'en' ? 'Pick a category' : 'Choisis une catégorie',
      60,
    ),
    items: items.slice(0, 20),
  }
}

export function buildProductsScreenData(params: {
  category: CatalogCategory | null
  products: CatalogProduct[]
  currency: string
  lang: Lang
}): Record<string, unknown> {
  const { category, products, currency, lang } = params
  const catName = category
    ? lang === 'en' && category.nameEn?.trim()
      ? category.nameEn.trim()
      : category.name
    : lang === 'en'
      ? 'Full menu'
      : 'Tout le menu'

  const items: FlowNavItem[] = []
  for (const p of products.slice(0, 19)) {
    const pName = lang === 'en' && p.nameEn?.trim() ? p.nameEn.trim() : p.name
    const navItem: FlowNavItem = {
      id: `prod_${p.productNumber}`,
      'main-content': {
        title: clampText(pName, 30),
        ...(p.description?.trim() ? { description: clampText(p.description.trim(), 20) } : {}),
        ...(p.description?.trim() ? { metadata: clampText(p.description.trim(), 80) } : {}),
      },
      end: {
        title: formatCompactFlowPrice(p.price, currency),
      },
    }
    if (p.imageThumbBase64?.trim()) {
      navItem.start = {
        image: p.imageThumbBase64.trim(),
        'alt-text': clampText(pName, 30),
      }
    }
    items.push(navItem)
  }

  items.push({
    id: '__back_categories__',
    'main-content': {
      title: clampText(lang === 'en' ? '← Back to menu' : '← Retour catégories', 30),
      description: clampText(lang === 'en' ? 'Categories' : 'Voir le menu', 20),
    },
  })

  return {
    category_title: clampText(catName, 30),
    category_subtitle: clampText(
      lang === 'en' ? 'What would you like?' : 'Qu’est-ce qui te ferait plaisir ?',
      60,
    ),
    items: items.slice(0, 20),
  }
}

export function buildProductDetailScreenData(params: {
  product: CatalogProduct
  currency: string
  lang: Lang
  errorMessage?: string
}): Record<string, unknown> {
  const { product, currency, lang, errorMessage } = params
  const pName = lang === 'en' && product.nameEn?.trim() ? product.nameEn.trim() : product.name
  const groups = (product.options ?? []).slice(0, 3)

  const formatChoices = (groupIdx: number) => {
    const group = groups[groupIdx]
    if (!group || group.choices.length === 0) {
      return [{ id: 'none', title: '-' }]
    }
    return group.choices.slice(0, 20).map((c) => {
      const suffix =
        c.priceDelta > 0 ? ` (+${formatCompactFlowPrice(c.priceDelta, currency)})` : ''
      return {
        id: c.id,
        title: clampText(`${c.label}${suffix}`, 30),
      }
    })
  }

  const groupTitle = (groupIdx: number) => {
    const group = groups[groupIdx]
    if (!group) return 'Option'
    return group.required
      ? clampText(`${group.title} *`, 40)
      : clampText(group.title, 40)
  }

  const hasImg = Boolean(product.imageThumbBase64?.trim())
  const hasDesc = Boolean(product.description?.trim())

  return {
    product_number: String(product.productNumber),
    product_name: clampText(pName, 40),
    product_price: formatPrice(product.price, currency),
    has_description: hasDesc,
    product_description: hasDesc ? product.description!.trim().slice(0, 300) : ' ',
    has_image: hasImg,
    product_image: hasImg ? product.imageThumbBase64!.trim() : FALLBACK_TINY_IMAGE_BASE64,
    has_error: Boolean(errorMessage),
    error_message: errorMessage || ' ',
    qty_label: lang === 'en' ? 'Quantity' : 'Quantité',
    note_label:
      lang === 'en'
        ? 'Kitchen note (optional, e.g. no pepper)'
        : 'Note cuisine (optionnel, ex: sans piment)',
    submit_label: lang === 'en' ? 'Add to order' : 'Valider',
    has_opt_1: Boolean(groups[0] && groups[0].choices.length > 0),
    opt_1_title: groupTitle(0),
    opt_1_choices: formatChoices(0),
    has_opt_2: Boolean(groups[1] && groups[1].choices.length > 0),
    opt_2_title: groupTitle(1),
    opt_2_choices: formatChoices(1),
    has_opt_3: Boolean(groups[2] && groups[2].choices.length > 0),
    opt_3_title: groupTitle(2),
    opt_3_choices: formatChoices(2),
  }
}

export function buildCartScreenData(params: {
  cart: CartSnapshot
  currency: string
  lang: Lang
}): Record<string, unknown> {
  const { cart, currency, lang } = params
  if (cart.items.length === 0) {
    return {
      cart_title: lang === 'en' ? 'Your cart' : 'Votre panier',
      cart_summary:
        lang === 'en'
          ? 'Your cart is empty right now.'
          : 'Votre panier est vide pour le moment.',
      has_items: false,
      remove_label: lang === 'en' ? 'Remove an item' : 'Retirer un article',
      removable_items: [{ id: 'none', title: '-' }],
      checkout_label: lang === 'en' ? 'Back to menu' : 'Retour au menu',
    }
  }

  const lines = cart.items.map((item) => {
    const name = lang === 'en' && item.nameEn?.trim() ? item.nameEn.trim() : item.name
    const mods = formatItemModifiersText(item.selectedOptions, item.note, lang)
    const modSuffix = mods ? ` (${mods})` : ''
    return `• ${item.quantity}x ${name}${modSuffix} — ${formatPrice(
      item.unitPrice * item.quantity,
      currency,
    )}`
  })
  lines.push('')
  lines.push(
    lang === 'en'
      ? `Subtotal: ${formatPrice(cart.subtotal, currency)}`
      : `Sous-total : ${formatPrice(cart.subtotal, currency)}`,
  )

  return {
    cart_title: lang === 'en' ? 'My order' : 'Ma commande',
    cart_summary: lines.join('\n').slice(0, 1000),
    has_items: true,
    remove_label:
      lang === 'en' ? 'Remove an item (optional)' : 'Retirer un article (optionnel)',
    removable_items: cart.items.slice(0, 20).map((item) => ({
      id: item.id,
      title: clampText(`${item.quantity}x ${item.name}`, 30),
    })),
    checkout_label:
      lang === 'en' ? 'Save & continue' : 'Enregistrer ma commande',
  }
}

function makeCheckoutSuccessResponse(
  flowToken: string,
  cart: CartSnapshot,
): Record<string, unknown> {
  const itemsCount = cart.items.reduce((sum, i) => sum + i.quantity, 0)
  return {
    screen: 'SUCCESS',
    data: {
      extension_message_response: {
        params: {
          flow_token: flowToken,
          action: 'checkout',
          items_count: String(itemsCount),
          subtotal: String(cart.subtotal),
        },
      },
    },
  }
}

/**
 * Handles all decrypted Meta WhatsApp Flow Data API v3.0 actions (`ping`, `INIT`, `BACK`, `data_exchange`).
 */
export async function handleFlowDataExchange(params: {
  db: Database | null
  appEnv: AppEnv
  decryptedBody: Record<string, unknown>
}): Promise<Record<string, unknown>> {
  const { db, appEnv, decryptedBody } = params
  const action = String(decryptedBody.action ?? '').trim()

  if (action === 'ping') {
    return { data: { status: 'active' } }
  }

  const flowToken = String(decryptedBody.flow_token ?? '').trim()
  const tokenClaims = await verifyFlowToken(flowToken, appEnv.APP_ENCRYPTION_KEY)
  if (!tokenClaims || !db) {
    return {
      screen: 'CART',
      data: {
        cart_title: 'Session expirée',
        cart_summary:
          'Cette fenêtre de menu a expiré. Ferme-la et envoie *#menu* dans le chat.',
        has_items: false,
        remove_label: '-',
        removable_items: [{ id: 'none', title: '-' }],
        checkout_label: 'Fermer',
      },
    }
  }

  const { merchantId, customerPhone, lang } = tokenClaims

  const [[merchant], catalog, cart] = await Promise.all([
    db
      .select({
        id: schema.merchants.id,
        name: schema.merchants.name,
        currency: schema.merchants.currency,
        isOpen: schema.merchants.isOpen,
      })
      .from(schema.merchants)
      .where(and(eq(schema.merchants.id, merchantId)))
      .limit(1),
    loadMerchantCatalog(db, merchantId),
    getCartWithItems(db, merchantId, customerPhone),
  ])

  if (!merchant) {
    return {
      screen: 'CART',
      data: {
        cart_title: 'Boutique introuvable',
        cart_summary: 'Ce commerce est indisponible pour le moment.',
        has_items: false,
        remove_label: '-',
        removable_items: [{ id: 'none', title: '-' }],
        checkout_label: 'Fermer',
      },
    }
  }

  const currency = merchant.currency || 'FCFA'

  if (action === 'INIT' || action === 'BACK') {
    return {
      screen: 'CATEGORIES',
      data: buildCategoriesScreenData({
        merchantName: merchant.name,
        catalog,
        cart,
        currency,
        lang,
      }),
    }
  }

  const payload = (decryptedBody.data as Record<string, unknown> | undefined) ?? {}
  const subAction = String(payload.action ?? '').trim()

  if (subAction === 'select_category') {
    const selectedId = String(payload.selected_id ?? '').trim()
    if (selectedId === '__cart__') {
      return {
        screen: 'CART',
        data: buildCartScreenData({ cart, currency, lang }),
      }
    }
    if (selectedId === '__submit__') {
      if (cart.items.length > 0) {
        return makeCheckoutSuccessResponse(flowToken, cart)
      }
      return {
        screen: 'CATEGORIES',
        data: buildCategoriesScreenData({
          merchantName: merchant.name,
          catalog,
          cart,
          currency,
          lang,
        }),
      }
    }
    if (selectedId === '__all__') {
      return {
        screen: 'PRODUCTS',
        data: buildProductsScreenData({
          category: null,
          products: catalog.products,
          currency,
          lang,
        }),
      }
    }

    const catId = selectedId.startsWith('cat_') ? selectedId.slice('cat_'.length) : selectedId
    const category = catalog.categories.find((c) => c.id === catId) ?? null
    const products = category
      ? catalog.products.filter((p) => p.categoryId === category.id)
      : catalog.products

    return {
      screen: 'PRODUCTS',
      data: buildProductsScreenData({
        category,
        products,
        currency,
        lang,
      }),
    }
  }

  if (subAction === 'select_product') {
    const selectedId = String(payload.selected_id ?? '').trim()
    if (selectedId === '__back_categories__' || !selectedId.startsWith('prod_')) {
      return {
        screen: 'CATEGORIES',
        data: buildCategoriesScreenData({
          merchantName: merchant.name,
          catalog,
          cart,
          currency,
          lang,
        }),
      }
    }

    const productNum = Number.parseInt(selectedId.slice('prod_'.length), 10)
    const product = catalog.products.find((p) => p.productNumber === productNum)
    if (!product) {
      return {
        screen: 'CATEGORIES',
        data: buildCategoriesScreenData({
          merchantName: merchant.name,
          catalog,
          cart,
          currency,
          lang,
        }),
      }
    }

    return {
      screen: 'PRODUCT_DETAIL',
      data: buildProductDetailScreenData({ product, currency, lang }),
    }
  }

  if (subAction === 'add_to_cart') {
    const productNum = Number.parseInt(String(payload.product_number ?? ''), 10)
    const product = Number.isFinite(productNum)
      ? await findActiveProductByNumber(db, merchantId, productNum)
      : null

    if (!product) {
      return {
        screen: 'CATEGORIES',
        data: buildCategoriesScreenData({
          merchantName: merchant.name,
          catalog,
          cart,
          currency,
          lang,
        }),
      }
    }

    const optValues = [payload.opt_1, payload.opt_2, payload.opt_3].map((v) =>
      typeof v === 'string' ? v.trim() : '',
    )

    // Enforce required options on first 3 groups visible in Flow
    const groups = (product.options ?? []).slice(0, 3)
    const missingRequired = groups.find(
      (g, idx) => g.required && g.choices.length > 0 && !optValues[idx],
    )
    if (missingRequired) {
      return {
        screen: 'PRODUCT_DETAIL',
        data: buildProductDetailScreenData({
          product,
          currency,
          lang,
          errorMessage:
            lang === 'en'
              ? `Please choose "${missingRequired.title}".`
              : `Merci de choisir « ${missingRequired.title} ».`,
        }),
      }
    }

    const rawQty = Number.parseInt(String(payload.quantity ?? '1'), 10)
    const qty = Number.isFinite(rawQty) ? Math.max(1, Math.min(50, rawQty)) : 1
    const note = typeof payload.note === 'string' ? payload.note.trim() : undefined

    await addCartItem(db, merchantId, customerPhone, product.productNumber, qty, {
      optionLabels: optValues.filter(Boolean),
      note,
    })

    const updatedCart = await getCartWithItems(db, merchantId, customerPhone)
    return {
      screen: 'CATEGORIES',
      data: buildCategoriesScreenData({
        merchantName: merchant.name,
        catalog,
        cart: updatedCart,
        currency,
        lang,
      }),
    }
  }

  if (subAction === 'remove_cart_item') {
    const itemId = String(payload.item_id ?? '').trim()
    if (itemId && itemId !== 'none') {
      await removeCartItemById(db, merchantId, customerPhone, itemId)
    }
    const updatedCart = await getCartWithItems(db, merchantId, customerPhone)
    if (updatedCart.items.length === 0) {
      return {
        screen: 'CATEGORIES',
        data: buildCategoriesScreenData({
          merchantName: merchant.name,
          catalog,
          cart: updatedCart,
          currency,
          lang,
        }),
      }
    }
    return {
      screen: 'CART',
      data: buildCartScreenData({ cart: updatedCart, currency, lang }),
    }
  }

  if (subAction === 'checkout') {
    if (cart.items.length === 0) {
      return {
        screen: 'CATEGORIES',
        data: buildCategoriesScreenData({
          merchantName: merchant.name,
          catalog,
          cart,
          currency,
          lang,
        }),
      }
    }
    return makeCheckoutSuccessResponse(flowToken, cart)
  }

  return {
    screen: 'CATEGORIES',
    data: buildCategoriesScreenData({
      merchantName: merchant.name,
      catalog,
      cart,
      currency,
      lang,
    }),
  }
}
