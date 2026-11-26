import { describe, expect, it } from 'vitest'
import { normalizePhone, phonesEqual } from '../src/lib/phone'

describe('phone utilities', () => {
  it('normalizes valid Cameroon phone formats to E.164 digits without +', () => {
    expect(normalizePhone('650123456')).toBe('237650123456')
    expect(normalizePhone('0650123456')).toBe('237650123456')
    expect(normalizePhone('+237 650 12 34 56')).toBe('237650123456')
    expect(normalizePhone('237650123456')).toBe('237650123456')
    expect(normalizePhone('237-699-00-11-22')).toBe('237699001122')
  })

  it('rejects empty or invalid phone numbers', () => {
    expect(normalizePhone('')).toBeNull()
    expect(normalizePhone(null)).toBeNull()
    expect(normalizePhone('123')).toBeNull()
    expect(normalizePhone('abc')).toBeNull()
  })

  it('compares numbers strictly without partial substring matching', () => {
    expect(phonesEqual('650123456', '+237 650 12 34 56')).toBe(true)
    expect(phonesEqual('0650123456', '237650123456')).toBe(true)
    expect(phonesEqual('237650123456', '237650123457')).toBe(false)
    expect(phonesEqual('237650123456', '650123')).toBe(false)
  })

  it('supports international E.164 digits without leading + (e.g. Meta webhook senders)', () => {
    expect(normalizePhone('905058995101')).toBe('905058995101')
    expect(phonesEqual('905058995101', '+90 505 899 51 01')).toBe(true)
    expect(normalizePhone('77001122')).toBeNull()
  })
})
