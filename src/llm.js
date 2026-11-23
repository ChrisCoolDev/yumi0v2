const fs = require('fs');
const path = require('path');

const SYSTEM_PROMPT_PATH = path.join(__dirname, 'prompts', 'system-prompt.md');

// ─── Provider Configuration ──────────────────────────
const GROQ_API_KEY = process.env.GROQ_API_KEY || '';
const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.1-8b-instant';
const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

// Load system prompt once at startup
let systemPrompt = '';
try {
  systemPrompt = fs.readFileSync(SYSTEM_PROMPT_PATH, 'utf-8');
  console.log('📝 Prompt système chargé avec succès.');
} catch (error) {
  console.error('⚠️ Impossible de charger le prompt système:', error.message);
  systemPrompt = 'Tu es un assistant commercial pour un commerce au Cameroun. Réponds poliment en français. Utilise la devise FCFA.';
}

console.log(`🧠 Provider LLM : GROQ`);
console.log(`   Modèle : ${GROQ_MODEL}`);
console.log(`   API Key : ${GROQ_API_KEY ? '✅ configurée' : '❌ MANQUANTE'}`);

/**
 * Main chat function
 */
async function chatWithLLM(history, additionalContext = '') {
  const fullSystemPrompt = additionalContext
    ? `${systemPrompt}\n\n--- CONTEXTE DYNAMIQUE ---\n${additionalContext}`
    : systemPrompt;

  // For Groq, keep only the last 6 messages to stay within token limits
  const trimmedHistory = history.slice(-6);

  const messages = [
    { role: 'system', content: fullSystemPrompt },
    ...trimmedHistory,
  ];

  return chatWithGroq(messages);
}

/**
 * Groq provider (OpenAI-compatible API) with retry on rate limit
 */
async function chatWithGroq(messages, retryCount = 0) {
  const MAX_RETRIES = 3;

  if (!GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY manquante dans le fichier .env');
  }

  const url = `${GROQ_BASE_URL}/chat/completions`;
  if (retryCount === 0) console.log(`⚡ Envoi à Groq (${GROQ_MODEL})...`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages,
        temperature: 0.7,
        top_p: 0.9,
        max_tokens: 300,
      }),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    // Handle rate limit with retry
    if (response.status === 429 && retryCount < MAX_RETRIES) {
      const waitTime = Math.pow(2, retryCount + 1) * 1000; // 2s, 4s, 8s
      console.log(`⏳ Rate limit Groq — retry dans ${waitTime / 1000}s (${retryCount + 1}/${MAX_RETRIES})...`);
      await new Promise((resolve) => setTimeout(resolve, waitTime));
      return chatWithGroq(messages, retryCount + 1);
    }

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Groq API error (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    const reply = data.choices?.[0]?.message?.content?.trim();

    if (!reply) throw new Error('Groq returned an empty response');

    console.log(`✅ Réponse Groq reçue (${reply.length} chars)`);
    return reply;
  } catch (error) {
    clearTimeout(timeout);
    if (error.name === 'AbortError') {
      throw new Error('Groq timeout: la réponse a pris trop de temps (>30s)');
    }
    throw error;
  }
}

/**
 * Check if the LLM provider is reachable
 */
async function checkLLMHealth() {
  try {
    const response = await fetch(`${GROQ_BASE_URL}/models`, {
      headers: { 'Authorization': `Bearer ${GROQ_API_KEY}` },
      signal: AbortSignal.timeout(5000),
    });
    return { healthy: response.ok, models: [GROQ_MODEL] };
  } catch {
    return { healthy: false, models: [] };
  }
}

async function transcribeAudio(buffer, mimetype = 'audio/ogg') {
  if (!GROQ_API_KEY) {
    console.warn('⚠️ Transcription vocale requiert Groq. Ignoré.');
    return '';
  }

  const url = `${GROQ_BASE_URL}/audio/transcriptions`;
  const formData = new FormData();
  const blob = new Blob([buffer], { type: mimetype });
  formData.append('file', blob, 'audio.ogg');
  formData.append('model', 'whisper-large-v3-turbo');

  try {
    console.log(`🎙️ Envoi audio à Groq Whisper...`);
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${GROQ_API_KEY}`,
      },
      body: formData,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Groq Whisper API error (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    console.log(`✅ Audio transcrit: "${data.text}"`);
    return data.text || '';
  } catch (error) {
    console.error('Erreur transcription audio:', error.message);
    return '';
  }
}

/**
 * Analyze user intent when they provide an invalid input in the state machine
 * Returns 'QUESTION', 'CANCEL', or 'INVALID_INPUT'
 */
async function analyzeIntentWithLLM(text) {
  const prompt = `Tu es un classifieur d'intention. L'utilisateur a été invité à fournir une donnée stricte (comme un numéro de téléphone ou une adresse de livraison), mais a répondu par : "${text}".
  
Analyse ce texte et réponds UNIQUEMENT par l'un des trois mots-clés suivants (rien d'autre, pas de ponctuation) :
- QUESTION : Si l'utilisateur pose une vraie question, demande une précision, ou discute d'autre chose.
- CANCEL : S'il demande explicitement d'annuler, d'arrêter, de quitter ou de modifier sa commande.
- INVALID_INPUT : S'il essaie simplement de fournir l'information demandée mais que c'est mal formaté (ex: donne un faux numéro ou une adresse bizarre) ou si c'est incompréhensible.`;

  const messages = [{ role: 'system', content: prompt }];
  try {
    const reply = await chatWithGroq(messages);
    if (reply.includes('QUESTION')) return 'QUESTION';
    if (reply.includes('CANCEL')) return 'CANCEL';
    return 'INVALID_INPUT';
  } catch (error) {
    console.error('Erreur analyzeIntentWithLLM:', error.message);
    return 'INVALID_INPUT'; // Fallback
  }
}

module.exports = { chatWithLLM, checkLLMHealth, transcribeAudio, analyzeIntentWithLLM };
