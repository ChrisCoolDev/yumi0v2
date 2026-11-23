/**
 * WhatsApp Cloud API Client
 * Replaces Baileys socket-based runtime with HTTP calls to Meta's Graph API.
 */

const GRAPH_API_VERSION = process.env.WHATSAPP_API_VERSION || 'v22.0';
const GRAPH_API_BASE = `https://graph.facebook.com/${GRAPH_API_VERSION}`;

/**
 * Send a raw WhatsApp Cloud API request
 */
async function sendRequest(phoneNumberId, accessToken, body) {
  const url = `${GRAPH_API_BASE}/${phoneNumberId}/messages`;
  console.log('[DEBUG WA] POST', url, JSON.stringify(body));
  console.log('[DEBUG WA] Token prefix:', accessToken ? accessToken.substring(0, 15) + '...' : 'NULL');

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      ...body,
    }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const msg = error?.error?.message || `HTTP ${response.status}`;
    console.error(`❌ WhatsApp API error:`, JSON.stringify(error, null, 2));
    throw new Error(msg);
  }

  return response.json();
}

// ─── Text Messages ─────────────────────────────────────

/**
 * Send a simple text message
 */
async function sendTextMessage(phoneNumberId, accessToken, to, text) {
  return sendRequest(phoneNumberId, accessToken, {
    to,
    type: 'text',
    text: { body: text },
  });
}

/**
 * Send multiple text messages as separate bubbles (multi-bubble style)
 */
async function sendTextMessages(phoneNumberId, accessToken, to, messages) {
  for (const msg of messages) {
    if (msg && msg.trim()) {
      await sendTextMessage(phoneNumberId, accessToken, to, msg);
      // Small delay between messages for natural feel
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

// ─── Interactive Messages ──────────────────────────────

/**
 * Send an interactive button message (max 3 buttons)
 */
async function sendButtonMessage(phoneNumberId, accessToken, to, bodyText, buttons) {
  return sendRequest(phoneNumberId, accessToken, {
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: bodyText },
      action: {
        buttons: buttons.map((btn, index) => ({
          type: 'reply',
          reply: {
            id: btn.id || `btn_${index}`,
            title: btn.title.substring(0, 20), // Max 20 chars
          },
        })),
      },
    },
  });
}

/**
 * Send an interactive list message (for zones, payment methods, etc.)
 */
async function sendListMessage(phoneNumberId, accessToken, to, bodyText, buttonText, sections) {
  return sendRequest(phoneNumberId, accessToken, {
    to,
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: bodyText },
      action: {
        button: buttonText.substring(0, 20),
        sections: sections.map((section) => ({
          title: section.title?.substring(0, 24) || undefined,
          rows: section.rows.map((row) => ({
            id: row.id,
            title: row.title.substring(0, 24),
            description: row.description?.substring(0, 72) || undefined,
          })),
        })),
      },
    },
  });
}

/**
 * Send a WhatsApp Flow message
 */
async function sendFlowMessage(phoneNumberId, accessToken, to, bodyText, flowId, flowToken, flowData = {}) {
  return sendRequest(phoneNumberId, accessToken, {
    to,
    type: 'interactive',
    interactive: {
      type: 'flow',
      body: { text: bodyText },
      action: {
        name: 'flow',
        parameters: {
          flow_message_version: '3',
          flow_id: flowId,
          flow_token: flowToken,
          mode: 'draft', // Change to 'published' in production
          flow_cta: 'Voir le menu 📋',
          flow_action: 'navigate',
          flow_action_payload: {
            screen: 'COLLECTION_SCREEN',
            data: flowData,
          },
        },
      },
    },
  });
}

// ─── Media ─────────────────────────────────────────────

/**
 * Download a media file from WhatsApp Cloud API
 * Step 1: Get the media URL using the media ID
 * Step 2: Download the file from the URL
 */
async function downloadMedia(accessToken, mediaId) {
  // Step 1: Get the download URL
  const metaResponse = await fetch(`${GRAPH_API_BASE}/${mediaId}`, {
    headers: { 'Authorization': `Bearer ${accessToken}` },
  });

  if (!metaResponse.ok) {
    throw new Error(`Failed to get media URL: HTTP ${metaResponse.status}`);
  }

  const meta = await metaResponse.json();
  const mediaUrl = meta.url;

  if (!mediaUrl) {
    throw new Error('No media URL returned');
  }

  // Step 2: Download the actual file
  const fileResponse = await fetch(mediaUrl, {
    headers: { 'Authorization': `Bearer ${accessToken}` },
  });

  if (!fileResponse.ok) {
    throw new Error(`Failed to download media: HTTP ${fileResponse.status}`);
  }

  const arrayBuffer = await fileResponse.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

// ─── Read Receipts ─────────────────────────────────────

/**
 * Mark a message as read
 */
async function markAsRead(phoneNumberId, accessToken, messageId) {
  try {
    await sendRequest(phoneNumberId, accessToken, {
      status: 'read',
      message_id: messageId,
    });
  } catch (error) {
    // Non-critical — don't throw
    console.warn('⚠️ Could not mark message as read:', error.message);
  }
}

// ─── Webhook Parsing ───────────────────────────────────

/**
 * Extract messages from a webhook payload
 * Returns an array of parsed message objects
 */
function parseWebhookMessages(body) {
  const results = [];

  if (body.object !== 'whatsapp_business_account') return results;

  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field !== 'messages') continue;

      const value = change.value;
      const phoneNumberId = value?.metadata?.phone_number_id;
      const contacts = value?.contacts || [];
      const messages = value?.messages || [];

      for (const msg of messages) {
        const contact = contacts.find((c) => c.wa_id === msg.from) || {};
        const pushName = contact?.profile?.name || 'Client';

        const parsed = {
          phoneNumberId,
          from: msg.from,
          pushName,
          messageId: msg.id,
          timestamp: msg.timestamp,
          type: msg.type,
        };

        switch (msg.type) {
          case 'text':
            parsed.text = msg.text?.body || '';
            break;

          case 'audio':
            parsed.audio = {
              id: msg.audio?.id,
              mimeType: msg.audio?.mime_type || 'audio/ogg',
            };
            break;

          case 'image':
            parsed.image = {
              id: msg.image?.id,
              caption: msg.image?.caption || '',
              mimeType: msg.image?.mime_type,
            };
            parsed.text = msg.image?.caption || '';
            break;

          case 'interactive':
            if (msg.interactive?.type === 'button_reply') {
              parsed.text = msg.interactive.button_reply.title || '';
              parsed.buttonReply = {
                id: msg.interactive.button_reply.id,
                title: msg.interactive.button_reply.title,
              };
            } else if (msg.interactive?.type === 'list_reply') {
              parsed.text = msg.interactive.list_reply.title || '';
              parsed.listReply = {
                id: msg.interactive.list_reply.id,
                title: msg.interactive.list_reply.title,
                description: msg.interactive.list_reply.description,
              };
            } else if (msg.interactive?.type === 'nfm_reply') {
              // WhatsApp Flow response
              parsed.flowReply = {
                responseJson: msg.interactive.nfm_reply.response_json,
                body: msg.interactive.nfm_reply.body,
                name: msg.interactive.nfm_reply.name,
              };
              try {
                parsed.flowData = JSON.parse(msg.interactive.nfm_reply.response_json);
              } catch {
                parsed.flowData = {};
              }
            }
            break;

          default:
            // Unsupported message type
            parsed.text = '';
            break;
        }

        results.push(parsed);
      }
    }
  }

  return results;
}

module.exports = {
  sendTextMessage,
  sendTextMessages,
  sendButtonMessage,
  sendListMessage,
  sendFlowMessage,
  downloadMedia,
  markAsRead,
  parseWebhookMessages,
};
