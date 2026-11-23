/**
 * Webhook Server
 * - Receives WhatsApp messages from Meta Cloud API
 * - Receives payment confirmation callbacks from NotchPay
 */

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { isDbEnabled, query } = require('./db');
const { getOrderByPaymentRef, updateOrderStatus } = require('./order');
const { registerDelivery } = require('./delivery');
const { notifyMerchant, getCredentials } = require('./notify');
const { registerAdminApiRoutes } = require('./admin-api');
const { consumePaymentCallback } = require('./payment-events');
const { parseWebhookMessages, downloadMedia, markAsRead, sendTextMessage, sendTextMessages } = require('./whatsapp-api');
const { handleMessage } = require('./bot');
const { transcribeAudio } = require('./llm');

const WEBHOOK_PORT = process.env.WEBHOOK_PORT || 3000;
const WHATSAPP_VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || 'verify_token';

// Track processed message IDs to prevent duplicates
const processedMessages = new Set();
const MAX_PROCESSED = 2000;

function trimProcessedMessages() {
  if (processedMessages.size <= MAX_PROCESSED) return;
  const iterator = processedMessages.values();
  processedMessages.delete(iterator.next().value);
}

// ─── Merchant resolution from phone_number_id ──────────

let merchantResolver = null;

function setMerchantResolver(resolver) {
  merchantResolver = resolver;
}

async function resolveMerchant(phoneNumberId) {
  if (merchantResolver) {
    return merchantResolver(phoneNumberId);
  }
  // Fallback: use env-based default merchant
  const { getCachedDefaultMerchant } = require('./merchant');
  return getCachedDefaultMerchant();
}

// ─── NotchPay Helpers ──────────────────────────────────

function verifyNotchSignature(payload, signature, hash) {
  if (!signature || !hash) return false;
  const expected = crypto.createHmac('sha256', hash).update(payload).digest('hex');
  const received = Buffer.from(String(signature), 'hex');
  const calculated = Buffer.from(expected, 'hex');
  if (received.length !== calculated.length) return false;
  return crypto.timingSafeEqual(received, calculated);
}

function getReference(body) {
  return body?.data?.reference ||
    body?.data?.merchant_reference ||
    body?.transaction?.reference ||
    body?.reference ||
    null;
}

async function logWebhookEvent({ order, event, reference, signature, payload, processed = false }) {
  if (!isDbEnabled()) return;
  await query(
    `INSERT INTO webhook_events (
      merchant_id, provider, event_type, provider_reference, signature, payload, processed_at
    )
    VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
    [
      (order?.merchantId && order.merchantId !== 'default') ? order.merchantId : null,
      'notchpay',
      event || null,
      reference || null,
      signature || null,
      JSON.stringify(payload),
      processed ? new Date() : null,
    ],
  );
}

// ─── Server ─────────────────────────────────────────────

function startWebhookServer() {
  const app = express();

  // Security headers
  try {
    const helmet = require('helmet');
    app.use(helmet({
      contentSecurityPolicy: false, // Allow inline scripts for SPA
      crossOriginEmbedderPolicy: false,
    }));
  } catch {
    console.warn('⚠️ helmet non installé — headers de sécurité désactivés');
  }

  // API rate limiting
  try {
    const rateLimit = require('express-rate-limit');
    app.use('/api/', rateLimit({
      windowMs: 60 * 1000, // 1 minute
      max: 100,
      standardHeaders: true,
      legacyHeaders: false,
    }));
  } catch {
    // rate-limit not installed, skip
  }

  // Logger
  app.use((req, res, next) => {
    console.log(`[HTTP] ${req.method} ${req.url}`);
    next();
  });

  // Register Admin APIs
  registerAdminApiRoutes(app);

  // Redirect root to admin dashboard
  app.get('/', (req, res) => res.redirect('/admin/'));

  // Serve static frontend files
  const distPath = path.resolve(__dirname, '../frontend/dist');
  app.use(express.static(distPath));

  // Single Page Application (SPA) routing
  app.get(['/admin', '/admin/*'], (req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });

  // Health check
  app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'whatsapp-bot-cloud-api' });
  });

  // ─── WhatsApp Webhook Verification ────────────────────
  app.get('/webhook/whatsapp', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode === 'subscribe' && token === WHATSAPP_VERIFY_TOKEN) {
      console.log('✅ WhatsApp webhook verified');
      return res.status(200).send(challenge);
    }

    console.warn('❌ WhatsApp webhook verification failed');
    res.sendStatus(403);
  });

  // ─── WhatsApp Incoming Messages ───────────────────────
  app.post('/webhook/whatsapp', express.json(), async (req, res) => {
    // Always respond 200 immediately (Meta requirement)
    res.sendStatus(200);

    try {
      const parsedMessages = parseWebhookMessages(req.body);

      for (const msg of parsedMessages) {
        // Deduplication
        if (processedMessages.has(msg.messageId)) continue;
        processedMessages.add(msg.messageId);
        trimProcessedMessages();

        // Resolve merchant from phone_number_id
        const merchant = await resolveMerchant(msg.phoneNumberId);
        if (!merchant) {
          console.warn(`⚠️ No merchant found for phone_number_id: ${msg.phoneNumberId}`);
          continue;
        }

        const { phoneNumberId, accessToken } = getCredentials(merchant);
        if (!phoneNumberId || !accessToken) {
          console.warn(`⚠️ Missing credentials for merchant: ${merchant.name}`);
          continue;
        }

        // Extract text content
        let text = msg.text || '';

        // Handle audio messages (voice notes)
        if (msg.type === 'audio' && msg.audio?.id) {
          try {
            console.log(`[AUDIO] Téléchargement d'un message vocal de ${msg.pushName}...`);
            const buffer = await downloadMedia(accessToken, msg.audio.id);
            text = await transcribeAudio(buffer, msg.audio.mimeType);
          } catch (err) {
            console.error('Erreur traitement audio:', err.message);
          }
        }

        // Handle interactive replies (buttons, lists)
        if (msg.buttonReply) {
          text = msg.buttonReply.id; // Use the button ID as intent
        } else if (msg.listReply) {
          text = msg.listReply.id; // Use the list item ID as intent
        }

        // Handle Flow responses
        if (msg.flowReply && msg.flowData) {
          text = `__FLOW_RESPONSE__:${JSON.stringify(msg.flowData)}`;
        }

        if (!text.trim()) continue;

        const sender = msg.from;
        const pushName = msg.pushName;

        console.log(`[INCOMING] merchant=${merchant.slug || merchant.id}, sender=${sender}`);
        console.log(`${pushName}: ${text}`);

        // Mark as read
        markAsRead(phoneNumberId, accessToken, msg.messageId);

        try {
          const reply = await handleMessage({ merchant, sender, pushName, text });

          if (!reply) continue;

          // Send response(s)
          // Normalize reply to an array
          const replies = Array.isArray(reply) ? reply : [reply];
          
          for (const bubble of replies) {
            if (!bubble) continue;

            if (typeof bubble === 'string') {
              await sendTextMessage(phoneNumberId, accessToken, sender, bubble);
            } else if (bubble.type === 'buttons') {
              const { sendButtonMessage } = require('./whatsapp-api');
              await sendButtonMessage(phoneNumberId, accessToken, sender, bubble.body, bubble.buttons);
            } else if (bubble.type === 'list') {
              const { sendListMessage } = require('./whatsapp-api');
              await sendListMessage(phoneNumberId, accessToken, sender, bubble.body, bubble.buttonText, bubble.sections);
            } else if (bubble.type === 'flow') {
              const { sendFlowMessage } = require('./whatsapp-api');
              await sendFlowMessage(phoneNumberId, accessToken, sender, bubble.body, bubble.flowId, bubble.flowToken, bubble.flowData);
            }
            await new Promise((r) => setTimeout(r, 400));
          }
          console.log(`  → ${replies.length} messages envoyés`);
        } catch (error) {
          console.error(`Erreur traitement message:`, error.message);
          await sendTextMessage(phoneNumberId, accessToken, sender,
            'Désolé, j\'ai un souci technique. Réessaie dans un instant.');
        }
      }
    } catch (error) {
      console.error('❌ Erreur webhook WhatsApp:', error.message);
    }
  });

  // ─── NotchPay Webhook ─────────────────────────────────
  app.post('/webhook/notchpay', express.raw({ type: 'application/json' }), async (req, res) => {
    const rawPayload = req.body.toString('utf-8');
    let body;

    try {
      body = JSON.parse(rawPayload);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON' });
    }

    console.log('📨 Webhook NotchPay reçu:', JSON.stringify(body, null, 2));

    const event = body.event || body.type;
    const reference = getReference(body);
    const signature = req.headers['x-notch-signature'];

    try {
      if (!reference) {
        await logWebhookEvent({ event, reference, signature, payload: body });
        return res.status(400).json({ error: 'Missing reference' });
      }

      const order = await getOrderByPaymentRef(reference);
      if (!order) {
        await logWebhookEvent({ event, reference, signature, payload: body });
        return res.status(404).json({ error: 'Order not found' });
      }

      const webhookHash = order.merchant?.payment?.webhookHash || process.env.NOTCHPAY_WEBHOOK_HASH || '';
      if (webhookHash && !verifyNotchSignature(rawPayload, signature, webhookHash)) {
        await logWebhookEvent({ order, event, reference, signature, payload: body });
        return res.status(403).json({ error: 'Invalid signature' });
      }

      // Handle payment completion
      if (event === 'payment.complete' || body.data?.status === 'complete') {
        console.log(`✅ Paiement confirmé par webhook (ref: ${reference})`);

        await updateOrderStatus(order, 'paid');

        const callback = consumePaymentCallback(reference);
        if (callback) {
          await callback(order);
        } else {
          await registerDelivery(order);
          await notifyMerchant(order, order.customerName || 'Client');
        }

        await logWebhookEvent({ order, event, reference, signature, payload: body, processed: true });
        return res.status(200).json({ received: true });
      }

      // Handle payment failure
      if (event === 'payment.failed' || body.data?.status === 'failed') {
        console.log(`❌ Paiement échoué (ref: ${reference})`);

        await updateOrderStatus(order, 'payment_failed');

        const callback = consumePaymentCallback(reference);
        if (callback) {
          await callback(null);
        }

        await logWebhookEvent({ order, event, reference, signature, payload: body, processed: true });
        return res.status(200).json({ received: true });
      }

      console.log(`📨 Webhook event non traité: ${event}`);
      await logWebhookEvent({ order, event, reference, signature, payload: body });
      res.status(200).json({ received: true });
    } catch (error) {
      console.error('❌ Erreur traitement webhook:', error.message);
      res.status(500).json({ error: 'Internal error' });
    }
  });

  app.listen(WEBHOOK_PORT, '0.0.0.0', () => {
    console.log(`🌐 Serveur webhook démarré sur le port ${WEBHOOK_PORT}`);
    console.log(`   → WhatsApp: POST http://localhost:${WEBHOOK_PORT}/webhook/whatsapp`);
    console.log(`   → NotchPay: POST http://localhost:${WEBHOOK_PORT}/webhook/notchpay`);
  });

  return app;
}

module.exports = {
  startWebhookServer,
  setMerchantResolver,
};
