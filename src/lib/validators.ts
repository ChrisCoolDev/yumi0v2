import { z } from 'zod'
import { isValidMediaKey } from './media-storage'
import { normalizePhone } from './phone'
import { productOptionGroupSchema } from './product-options'
import { CATEGORY_ICON_KEYS } from './storefront'

export const optionalMediaUrlSchema = z
  .string()
  .trim()
  .max(500, 'URL média trop longue (max 500 caractères).')
  .optional()
  .default('')
  .transform((val, ctx) => {
    if (!val) return ''
    if (val.startsWith('/api/media/')) {
      const key = val.slice('/api/media/'.length)
      if (!isValidMediaKey(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Clé média R2 invalide.',
        })
        return z.NEVER
      }
      return val
    }
    try {
      const parsed = new URL(val)
      if (parsed.protocol === 'https:') {
        return val
      }
    } catch {
      // Invalid URL handled below
    }
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'URL média invalide (chemin /api/media/... ou HTTPS requis).',
    })
    return z.NEVER
  })

export const optionalThumbBase64Schema = z
  .string()
  .optional()
  .default('')
  .transform((val, ctx) => {
    const trimmed = val.trim()
    if (!trimmed) return ''
    const cleaned = trimmed.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
    if (cleaned.length > 40_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'La miniature est trop volumineuse (max 25 Ko).',
      })
      return z.NEVER
    }
    if (!/^[A-Za-z0-9+/=]+$/.test(cleaned)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Format Base64 invalide pour la miniature.',
      })
      return z.NEVER
    }
    return cleaned
  })

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Le slug doit contenir au moins 2 caracteres.')
  .max(60, 'Le slug ne doit pas depasser 60 caracteres.')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Le slug ne doit contenir que lettres, chiffres et tirets.')

export const optionalPhoneSchema = z
  .string()
  .trim()
  .optional()
  .default('')
  .transform((val, ctx) => {
    if (!val) return null
    const normalized = normalizePhone(val)
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Numero de telephone invalide (ex: 650123456 ou +237650123456).',
      })
      return z.NEVER
    }
    return normalized
  })

export const requiredPhoneSchema = z
  .string()
  .trim()
  .min(6, 'Le numero de telephone est requis.')
  .transform((val, ctx) => {
    const normalized = normalizePhone(val)
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Numero de telephone invalide (ex: 650123456 ou +237650123456).',
      })
      return z.NEVER
    }
    return normalized
  })

export const createMerchantSchema = z.object({
  slug: slugSchema,
  name: z.string().trim().min(2, 'Le nom doit contenir au moins 2 caracteres.').max(100),
  description: z.string().trim().max(500).optional().default(''),
  currency: z.string().trim().min(1).max(10).optional().default('FCFA'),
  language: z.enum(['fr', 'en']).optional().default('fr'),
  ownerPhone: optionalPhoneSchema,
  phoneNumberId: z.string().trim().optional().default(''),
  accessToken: z.string().trim().optional().default(''),
  wabaId: z.string().trim().optional().default(''),
  displayPhone: z.string().trim().optional().default(''),
  seedDefaults: z.boolean().optional().default(true),
})

export const createInvitationSchema = z.object({
  merchantId: z.string().uuid('Commerce invalide.'),
  email: z.string().trim().toLowerCase().email('Adresse e-mail invalide.'),
  role: z.enum(['owner', 'manager']).optional().default('owner'),
  expiresInHours: z.number().int().min(1).max(168).optional().default(48),
})

export const updateStoreProfileSchema = z.object({
  name: z.string().trim().min(2, 'Le nom doit contenir au moins 2 caracteres.').max(100),
  description: z.string().trim().max(500).optional().default(''),
  currency: z.string().trim().min(1).max(10).optional().default('FCFA'),
  language: z.enum(['fr', 'en']).optional().default('fr'),
  ownerPhone: optionalPhoneSchema,
  testMode: z.boolean().optional().default(true),
  isOpen: z.boolean().optional().default(true),
  openingHoursText: z.string().trim().max(200).optional().default(''),
  coverImageUrl: optionalMediaUrlSchema,
  logoImageUrl: optionalMediaUrlSchema,
  addressText: z.string().trim().max(160).optional().default(''),
  deliveryTimeText: z.string().trim().max(80).optional().default(''),
  maxCashOrderAmount: z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? null : v),
    z.coerce.number().int().min(0).nullable(),
  ),
  requireMomoFirstOrder: z.boolean().optional().default(false),
})

export const saveNotchPaySchema = z.object({
  publicKey: z.string().trim().min(6, 'La cle publique NotchPay est requise.'),
  secretKey: z.string().trim().optional().default(''),
  webhookHash: z.string().trim().optional().default(''),
  sandbox: z.boolean().default(true),
  enabledMethods: z
    .object({
      mtn: z.boolean(),
      orange: z.boolean(),
      cash: z.boolean(),
    })
    .default({ mtn: true, orange: true, cash: true }),
  allowPickup: z.boolean().default(true),
  allowDelivery: z.boolean().default(true),
})

export function validateNotchPaySecrets(
  input: { secretKey?: string; webhookHash?: string },
  hasExistingAccount: boolean,
): { valid: true } | { valid: false; message: string } {
  const secretKey = (input.secretKey ?? '').trim()
  const webhookHash = (input.webhookHash ?? '').trim()

  if (!hasExistingAccount) {
    if (!secretKey) {
      return {
        valid: false,
        message: 'La cle secrete NotchPay est obligatoire lors de la configuration initiale.',
      }
    }
    if (!webhookHash) {
      return {
        valid: false,
        message:
          'Le Webhook Hash NotchPay est obligatoire pour securiser la verification des paiements.',
      }
    }
  }
  return { valid: true }
}

export const saveWhatsAppSchema = z.object({
  phoneNumberId: z.string().trim().min(4, 'Le Phone Number ID Meta est requis.'),
  accessToken: z.string().trim().optional().default(''),
  wabaId: z.string().trim().optional().default(''),
  displayPhone: z.string().trim().optional().default(''),
  flowId: z.string().trim().max(100).optional().default(''),
})

export function validateWhatsAppToken(
  input: { accessToken?: string },
  hasExistingAccount: boolean,
): { valid: true } | { valid: false; message: string } {
  const token = (input.accessToken ?? '').trim()
  if (!hasExistingAccount && !token) {
    return {
      valid: false,
      message: "Le token d'acces WhatsApp Cloud API est obligatoire lors de la configuration initiale.",
    }
  }
  return { valid: true }
}

export const saveCategorySchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Le nom de la categorie est requis.').max(100),
  nameEn: z.string().trim().max(100).optional().default(''),
  icon: z.enum(CATEGORY_ICON_KEYS).or(z.literal('')).optional().default(''),
  imageUrl: optionalMediaUrlSchema,
  imageThumbBase64: optionalThumbBase64Schema,
  sortOrder: z.coerce.number().int().min(0).optional().default(0),
})

export const saveProductSchema = z.object({
  id: z.string().uuid().optional(),
  categoryId: z.string().uuid('Categorie invalide.'),
  productNumber: z.coerce.number().int().min(1).optional(),
  name: z.string().trim().min(1, 'Le nom du produit est requis.').max(120),
  nameEn: z.string().trim().max(120).optional().default(''),
  description: z.string().trim().max(500).optional().default(''),
  price: z.coerce.number().int().min(0, 'Le prix doit etre positif ou nul.'),
  originalPrice: z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? null : v),
    z.coerce.number().int().min(0, 'Le prix barre doit etre positif ou nul.').nullable(),
  ),
  isFeatured: z.boolean().optional().default(false),
  promoBadge: z.string().trim().max(24, 'Badge promo limite a 24 caracteres.').optional().default(''),
  imageUrl: optionalMediaUrlSchema,
  imageThumbBase64: optionalThumbBase64Schema,
  options: z.array(productOptionGroupSchema).max(10).optional().default([]),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.coerce.number().int().min(0).optional().default(0),
})

export const saveZoneSchema = z.object({
  id: z.string().uuid().optional(),
  quarter: z.string().trim().min(1, 'Le quartier est requis.').max(80).default('Général'),
  zoneNumber: z.coerce.number().int().min(1).optional(),
  name: z.string().trim().min(1, 'Le nom du secteur est requis.').max(120),
  price: z.coerce.number().int().min(0, 'Les frais de livraison doivent etre positifs ou nuls.'),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.coerce.number().int().min(0).optional().default(0),
})

export const saveDriverSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Le nom du livreur est requis.').max(100),
  phone: requiredPhoneSchema,
  status: z.enum(['active', 'inactive']).optional().default('active'),
})
