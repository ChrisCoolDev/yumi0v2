import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { generateText, stepCountIs, tool } from 'ai'
import { z } from 'zod'
import type { AppEnv } from '@/lib/env'
import { logger } from '@/lib/logger'

export const addToCartInputSchema = z.object({
  productNumber: z.number().int().min(1).describe('The product catalog number (#N)'),
  quantity: z.number().int().min(1).max(50).default(1).describe('Quantity to add (1-50)'),
  optionLabels: z
    .array(z.string().trim().min(1).max(60))
    .max(10)
    .optional()
    .describe('Chosen option labels or IDs from the product options, e.g. ["Plantains", "Sauce BBQ"]'),
  note: z
    .string()
    .trim()
    .max(160)
    .optional()
    .describe('Optional kitchen instruction such as "sans piment" or "bien cuit"'),
})

export const removeFromCartInputSchema = z.object({
  productNumber: z.number().int().min(1).describe('The product catalog number (#N) to remove'),
})

export const emptyToolInputSchema = z.object({})

export interface OrderingAgentCallbacks {
  addToCart(
    productNumber: number,
    quantity: number,
    optionLabels?: string[],
    note?: string,
  ): Promise<string>
  removeFromCart(productNumber: number): Promise<string>
  showMenu(): Promise<string>
  reorderLastOrder(): Promise<string>
  proceedToCheckout(): Promise<string>
  cancelCart(): Promise<string>
}

export type UnexpectedInputIntent = 'QUESTION' | 'CANCEL' | 'INVALID_INPUT'

const CHUNK_SIZE = 8192

/**
 * Encodes a binary audio buffer into Base64 safely without overflowing the call stack.
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length))
    parts.push(String.fromCharCode(...slice))
  }
  return btoa(parts.join(''))
}

/**
 * Removes leaked model control tokens and legacy bracket action tags from LLM output.
 */
export function stripControlTokens(text: string): string {
  return text
    .replace(/<\|[^|>]*\|>/g, '')
    .replace(/<(?:thought|thinking)>[\s\S]*?<\/(?:thought|thinking)>/gi, '')
    .replace(/\[(?:ADD_TO_CART|REMOVE_FROM_CART|SHOW_MENU|CONFIRM_ORDER|CANCEL_CART)[^\]]*\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

async function transcribeWithWorkersAi(params: {
  aiBinding: Ai
  audioBytes: Uint8Array
  gatewayId?: string
}): Promise<string> {
  const base64Audio = uint8ArrayToBase64(params.audioBytes)
  const options = params.gatewayId ? { gateway: { id: params.gatewayId } } : undefined

  try {
    const turboRes = await params.aiBinding.run(
      '@cf/openai/whisper-large-v3-turbo',
      {
        audio: base64Audio,
        task: 'transcribe',
      },
      options,
    )
    const turboText = (turboRes?.text ?? '').trim()
    if (turboText) return turboText
  } catch (error) {
    logger.warn('whisper-large-v3-turbo failed, falling back to @cf/openai/whisper', {
      error: error instanceof Error ? error.message : String(error),
    })
  }

  const fallbackRes = await params.aiBinding.run(
    '@cf/openai/whisper',
    {
      audio: Array.from(params.audioBytes),
    },
    options,
  )

  return (fallbackRes?.text ?? '').trim()
}

const DEFAULT_GEMINI_MODEL = 'gemini-flash-lite-latest'
const GEMINI_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash']

export function getGeminiModelCascade(primaryModel?: string): string[] {
  const candidates = [primaryModel?.trim() || DEFAULT_GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS]
  return Array.from(new Set(candidates))
}

async function transcribeWithGemini(
  apiKey: string,
  modelId: string,
  audioBytes: Uint8Array,
  mimeType?: string,
): Promise<string> {
  const google = createGoogleGenerativeAI({ apiKey })
  const cleanMime = (mimeType?.split(';')[0] ?? 'audio/ogg').trim() || 'audio/ogg'
  let lastError: unknown = null

  for (const candidateModel of getGeminiModelCascade(modelId)) {
    try {
      const result = await generateText({
        model: google(candidateModel),
        temperature: 0,
        maxOutputTokens: 256,
        maxRetries: 0,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Transcribe this voice message verbatim in its original language (French or English). Output ONLY the transcription text with no commentary or quotes.',
              },
              {
                type: 'file',
                data: audioBytes,
                mediaType: cleanMime,
              },
            ],
          },
        ],
      })
      const cleaned = stripControlTokens(result.text)
      if (cleaned) return cleaned
    } catch (error) {
      lastError = error
      logger.warn('Gemini audio model failed, trying next model in cascade', {
        model: candidateModel,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  throw lastError instanceof Error ? lastError : new Error('All Gemini audio models failed')
}

/**
 * Transcribes a WhatsApp voice note using Workers AI (Whisper) and/or Gemini Flash
 * with primary/fallback routing based on `appEnv?.AI_PRIMARY_PROVIDER`.
 */
export async function transcribeWhatsAppAudio(params: {
  aiBinding?: Ai
  appEnv?: AppEnv
  audioBytes: Uint8Array
  mimeType?: string
  gatewayId?: string
}): Promise<string> {
  const hasWorkersAi = Boolean(params.aiBinding)
  const geminiKey = params.appEnv?.GOOGLE_GENERATIVE_AI_API_KEY?.trim() || ''
  const geminiModel = params.appEnv?.GEMINI_MODEL || DEFAULT_GEMINI_MODEL
  const order: Array<'workers-ai' | 'gemini'> =
    params.appEnv?.AI_PRIMARY_PROVIDER === 'gemini'
      ? ['gemini', 'workers-ai']
      : ['workers-ai', 'gemini']

  const available = order.filter((p) => (p === 'workers-ai' ? hasWorkersAi : Boolean(geminiKey)))
  if (available.length === 0) {
    throw new Error('No AI provider available for audio transcription')
  }

  let lastError: unknown = null

  for (const provider of available) {
    try {
      if (provider === 'gemini' && geminiKey) {
        const text = await transcribeWithGemini(
          geminiKey,
          geminiModel,
          params.audioBytes,
          params.mimeType,
        )
        if (text) return text
      } else if (provider === 'workers-ai' && params.aiBinding) {
        const text = await transcribeWithWorkersAi({
          aiBinding: params.aiBinding,
          audioBytes: params.audioBytes,
          gatewayId: params.gatewayId,
        })
        if (text) return text
      }
    } catch (error) {
      lastError = error
      logger.warn('Audio transcription provider failed, trying fallback if available', {
        provider,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  if (lastError) throw lastError
  return ''
}

function getProviderOrder(appEnv: AppEnv, aiBinding?: Ai): Array<'workers-ai' | 'gemini'> {
  const hasWorkersAi = Boolean(aiBinding)
  const hasGemini = Boolean(appEnv.GOOGLE_GENERATIVE_AI_API_KEY)

  const order: Array<'workers-ai' | 'gemini'> =
    appEnv.AI_PRIMARY_PROVIDER === 'gemini'
      ? ['gemini', 'workers-ai']
      : ['workers-ai', 'gemini']

  return order.filter((provider) => (provider === 'workers-ai' ? hasWorkersAi : hasGemini))
}

const GEMMA_TOOLS = [
  {
    type: 'function' as const,
    function: {
      name: 'add_to_cart',
      description: 'Add a product from the menu to the customer cart by product number and quantity.',
      parameters: {
        type: 'object',
        properties: {
          productNumber: {
            type: 'integer',
            description: 'The numeric product ID (#N) from the catalog',
            minimum: 1,
          },
          quantity: {
            type: 'integer',
            description: 'Number of units to add (between 1 and 50)',
            minimum: 1,
            maximum: 50,
            default: 1,
          },
          optionLabels: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Optional chosen option labels or IDs from the product options, e.g. ["Plantains", "Sauce BBQ"]',
          },
          note: {
            type: 'string',
            description: 'Optional kitchen instruction such as "sans piment" or "bien cuit"',
          },
        },
        required: ['productNumber'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'remove_from_cart',
      description: 'Remove a product from the customer cart by product number.',
      parameters: {
        type: 'object',
        properties: {
          productNumber: {
            type: 'integer',
            description: 'The numeric product ID (#N) to remove from the cart',
            minimum: 1,
          },
        },
        required: ['productNumber'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'show_menu',
      description: 'Send the formatted product catalog menu to the customer.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'reorder_last_order',
      description:
        'Copy all available items from the customer most recent previous order into their current cart when they ask for "same as last time" or "comme la dernière fois".',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'proceed_to_checkout',
      description:
        'Start checkout and show the order confirmation summary when the customer says they are done ordering or want to confirm/pay.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'cancel_cart',
      description: 'Empty the customer cart and reset the current order when the customer cancels.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
]

async function executeToolByName(
  name: string,
  rawArgs: unknown,
  callbacks: OrderingAgentCallbacks,
): Promise<string> {
  if (name === 'add_to_cart') {
    const parsed = addToCartInputSchema.safeParse(rawArgs)
    if (!parsed.success) {
      return `Invalid arguments for add_to_cart: ${parsed.error.message}`
    }
    return callbacks.addToCart(
      parsed.data.productNumber,
      parsed.data.quantity,
      parsed.data.optionLabels,
      parsed.data.note,
    )
  }

  if (name === 'remove_from_cart') {
    const parsed = removeFromCartInputSchema.safeParse(rawArgs)
    if (!parsed.success) {
      return `Invalid arguments for remove_from_cart: ${parsed.error.message}`
    }
    return callbacks.removeFromCart(parsed.data.productNumber)
  }

  if (name === 'show_menu') {
    emptyToolInputSchema.parse(rawArgs ?? {})
    return callbacks.showMenu()
  }

  if (name === 'reorder_last_order') {
    emptyToolInputSchema.parse(rawArgs ?? {})
    return callbacks.reorderLastOrder()
  }

  if (name === 'proceed_to_checkout') {
    emptyToolInputSchema.parse(rawArgs ?? {})
    return callbacks.proceedToCheckout()
  }

  if (name === 'cancel_cart') {
    emptyToolInputSchema.parse(rawArgs ?? {})
    return callbacks.cancelCart()
  }

  return `Unknown tool: ${name}`
}

async function runGemmaOrderingLoop(params: {
  aiBinding: Ai
  gatewayId?: string
  systemPrompt: string
  history: Array<{ role: 'user' | 'assistant'; content: string }>
  callbacks: OrderingAgentCallbacks
}): Promise<string> {
  const { aiBinding, gatewayId, systemPrompt, history, callbacks } = params
  const options = gatewayId ? { gateway: { id: gatewayId } } : undefined

  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: systemPrompt },
    ...history.map((h) => ({ role: h.role, content: h.content })),
  ]

  let lastToolFeedback = ''

  for (let step = 0; step < 4; step++) {
    const response = (await aiBinding.run(
      '@cf/google/gemma-4-26b-a4b-it',
      {
        messages: messages as never,
        tools: GEMMA_TOOLS,
        temperature: 0.3,
        max_tokens: 512,
        chat_template_kwargs: { enable_thinking: false },
        skip_special_tokens: true,
      },
      options,
    )) as {
      choices?: Array<{
        message?: {
          content?: string | null
          tool_calls?: Array<{
            id: string
            type: string
            function?: { name: string; arguments: string }
          }>
        }
      }>
      response?: string
    }

    const choiceMsg = response?.choices?.[0]?.message
    const toolCalls = choiceMsg?.tool_calls ?? []

    if (toolCalls.length === 0) {
      const rawText = choiceMsg?.content ?? response?.response ?? ''
      const cleaned = stripControlTokens(rawText)
      return cleaned || lastToolFeedback
    }

    messages.push({
      role: 'assistant',
      content: choiceMsg?.content ?? '',
      tool_calls: toolCalls,
    })

    for (const tc of toolCalls) {
      const fnName = tc.function?.name ?? ''
      let parsedArgs: unknown = {}
      try {
        parsedArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {}
      } catch {
        parsedArgs = {}
      }

      const toolResult = await executeToolByName(fnName, parsedArgs, callbacks)
      lastToolFeedback = toolResult

      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: toolResult,
      })
    }
  }

  return stripControlTokens(lastToolFeedback)
}

async function runGeminiOrderingAgent(params: {
  apiKey: string
  modelId: string
  systemPrompt: string
  history: Array<{ role: 'user' | 'assistant'; content: string }>
  callbacks: OrderingAgentCallbacks
}): Promise<string> {
  const google = createGoogleGenerativeAI({ apiKey: params.apiKey })
  const { callbacks } = params
  let lastError: unknown = null

  const tools = {
    add_to_cart: tool({
      description:
        'Add a product from the menu to the customer cart by product number, quantity, optional optionLabels and kitchen note.',
      inputSchema: addToCartInputSchema,
      execute: async ({ productNumber, quantity, optionLabels, note }) =>
        callbacks.addToCart(productNumber, quantity, optionLabels, note),
    }),
    remove_from_cart: tool({
      description: 'Remove a product from the customer cart by product number.',
      inputSchema: removeFromCartInputSchema,
      execute: async ({ productNumber }) => callbacks.removeFromCart(productNumber),
    }),
    show_menu: tool({
      description: 'Send the formatted product catalog menu to the customer.',
      inputSchema: emptyToolInputSchema,
      execute: async () => callbacks.showMenu(),
    }),
    reorder_last_order: tool({
      description:
        'Copy all available items from the customer most recent previous order into their current cart when they ask for "same as last time" or "comme la dernière fois".',
      inputSchema: emptyToolInputSchema,
      execute: async () => callbacks.reorderLastOrder(),
    }),
    proceed_to_checkout: tool({
      description:
        'Start checkout and show the order confirmation summary when the customer wants to confirm/pay.',
      inputSchema: emptyToolInputSchema,
      execute: async () => callbacks.proceedToCheckout(),
    }),
    cancel_cart: tool({
      description: 'Empty the customer cart and reset the current order.',
      inputSchema: emptyToolInputSchema,
      execute: async () => callbacks.cancelCart(),
    }),
  }

  for (const candidateModel of getGeminiModelCascade(params.modelId)) {
    try {
      const result = await generateText({
        model: google(candidateModel),
        system: params.systemPrompt,
        messages: params.history.map((m) => ({ role: m.role, content: m.content })),
        temperature: 0.3,
        maxOutputTokens: 512,
        maxRetries: 0,
        stopWhen: stepCountIs(4),
        tools,
      })
      return stripControlTokens(result.text)
    } catch (error) {
      lastError = error
      logger.warn('Gemini ordering model failed, trying next model in cascade', {
        model: candidateModel,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  throw lastError instanceof Error ? lastError : new Error('All Gemini ordering models failed')
}

/**
 * Runs the ordering AI assistant with primary/fallback routing between Workers AI (Gemma 4) and Gemini 2.5 Flash.
 */
export async function runOrderingAgent(params: {
  aiBinding?: Ai
  appEnv: AppEnv
  systemPrompt: string
  history: Array<{ role: 'user' | 'assistant'; content: string }>
  callbacks: OrderingAgentCallbacks
}): Promise<string> {
  const providers = getProviderOrder(params.appEnv, params.aiBinding)
  if (providers.length === 0) {
    throw new Error('No AI provider configured (Workers AI binding and Gemini API key missing)')
  }

  let lastError: unknown = null

  for (const provider of providers) {
    try {
      if (provider === 'workers-ai' && params.aiBinding) {
        return await runGemmaOrderingLoop({
          aiBinding: params.aiBinding,
          gatewayId: params.appEnv.CF_AI_GATEWAY_ID || undefined,
          systemPrompt: params.systemPrompt,
          history: params.history,
          callbacks: params.callbacks,
        })
      }

      if (provider === 'gemini' && params.appEnv.GOOGLE_GENERATIVE_AI_API_KEY) {
        return await runGeminiOrderingAgent({
          apiKey: params.appEnv.GOOGLE_GENERATIVE_AI_API_KEY,
          modelId: params.appEnv.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
          systemPrompt: params.systemPrompt,
          history: params.history,
          callbacks: params.callbacks,
        })
      }
    } catch (error) {
      lastError = error
      logger.warn('AI ordering provider failed, attempting fallback if available', {
        provider,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  throw lastError instanceof Error ? lastError : new Error('All AI providers failed')
}

const CANCEL_REGEX =
  /^(?:annuler|annule|cancel|stop|abandonner|arrete|arrête|quitter|exit|quit)\b/i

/**
 * Classifies an unexpected user message during a strict checkout step without mixing user text into system instructions.
 */
export async function classifyUnexpectedInput(params: {
  aiBinding?: Ai
  appEnv: AppEnv
  step: string
  userMessage: string
  lang: 'fr' | 'en'
}): Promise<UnexpectedInputIntent> {
  const trimmed = params.userMessage.trim()
  if (!trimmed) return 'INVALID_INPUT'
  if (CANCEL_REGEX.test(trimmed)) return 'CANCEL'

  const providers = getProviderOrder(params.appEnv, params.aiBinding)
  if (providers.length === 0) return 'INVALID_INPUT'

  const systemPrompt = [
    `You classify a WhatsApp user message sent during checkout step "${params.step}".`,
    'Reply with EXACTLY ONE word from: QUESTION, CANCEL, INVALID_INPUT.',
    '- QUESTION: user asks about the menu, products, prices, delivery, hours, or help.',
    '- CANCEL: user wants to cancel, abort, or stop the order.',
    '- INVALID_INPUT: anything else (typos, unrelated words, invalid numbers/text for this step).',
  ].join('\n')

  for (const provider of providers) {
    try {
      let raw = ''
      if (provider === 'workers-ai' && params.aiBinding) {
        const res = (await params.aiBinding.run(
          '@cf/google/gemma-4-26b-a4b-it',
          {
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: trimmed },
            ],
            temperature: 0,
            max_tokens: 16,
            chat_template_kwargs: { enable_thinking: false },
            skip_special_tokens: true,
          },
          params.appEnv.CF_AI_GATEWAY_ID
            ? { gateway: { id: params.appEnv.CF_AI_GATEWAY_ID } }
            : undefined,
        )) as { choices?: Array<{ message?: { content?: string | null } }> }
        raw = res?.choices?.[0]?.message?.content ?? ''
      } else if (provider === 'gemini' && params.appEnv.GOOGLE_GENERATIVE_AI_API_KEY) {
        const google = createGoogleGenerativeAI({
          apiKey: params.appEnv.GOOGLE_GENERATIVE_AI_API_KEY,
        })
        for (const candidateModel of getGeminiModelCascade(params.appEnv.GEMINI_MODEL)) {
          try {
            const res = await generateText({
              model: google(candidateModel),
              system: systemPrompt,
              messages: [{ role: 'user', content: trimmed }],
              temperature: 0,
              maxOutputTokens: 16,
              maxRetries: 0,
            })
            raw = res.text
            break
          } catch (modelErr) {
            logger.warn('Gemini intent classifier model failed, trying next model', {
              model: candidateModel,
              error: modelErr instanceof Error ? modelErr.message : String(modelErr),
            })
          }
        }
      }

      const normalized = stripControlTokens(raw).toUpperCase()
      if (normalized.includes('CANCEL')) return 'CANCEL'
      if (normalized.includes('QUESTION')) return 'QUESTION'
      if (normalized.includes('INVALID_INPUT')) return 'INVALID_INPUT'
    } catch (error) {
      logger.warn('Input intent classification failed', {
        provider,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return 'INVALID_INPUT'
}
