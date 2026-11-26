import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js'

/**
 * Normalizes a phone number into E.164 digits without leading `+` (e.g. `237650123456`).
 * Handles local Cameroon formats like `650123456` or `0650123456` as well as international inputs.
 */
export function normalizePhone(
  raw: string | null | undefined,
  defaultCountry: CountryCode = 'CM',
): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  const cleaned = trimmed.replace(/[\s().-]+/g, '')
  const candidate =
    defaultCountry === 'CM' && /^0[62]\d{7,8}$/.test(cleaned) ? cleaned.slice(1) : cleaned

  let parsed = parsePhoneNumberFromString(candidate, defaultCountry)
  if ((!parsed || !parsed.isValid()) && /^[1-9]\d{9,14}$/.test(cleaned)) {
    parsed = parsePhoneNumberFromString(`+${cleaned}`)
  }

  if (!parsed || !parsed.isValid()) {
    return null
  }

  return parsed.number.replace(/^\+/, '')
}

/**
 * Strictly compares two phone numbers after E.164 normalization.
 */
export function phonesEqual(
  a: string | null | undefined,
  b: string | null | undefined,
  defaultCountry: CountryCode = 'CM',
): boolean {
  const normA = normalizePhone(a, defaultCountry)
  const normB = normalizePhone(b, defaultCountry)
  if (!normA || !normB) return false
  return normA === normB
}
