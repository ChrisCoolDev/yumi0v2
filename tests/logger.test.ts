import { describe, expect, it, vi } from 'vitest'
import { logger } from '../src/lib/logger'

describe('structured logger', () => {
  it('emits JSON and redacts sensitive fields recursively', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {})

    logger.info('webhook received', {
      merchantId: 'm_123',
      accessToken: 'EAAG_super_secret',
      nested: {
        secretKey: 'sk_live_abc',
        webhookHash: 'wh_hash_xyz',
        authorization: 'Bearer xyz',
        safeField: 'visible',
      },
    })

    expect(spy).toHaveBeenCalledTimes(1)
    const logged = JSON.parse(spy.mock.calls[0][0] as string)
    expect(logged.level).toBe('info')
    expect(logged.message).toBe('webhook received')
    expect(logged.merchantId).toBe('m_123')
    expect(logged.accessToken).toBe('[REDACTED]')
    expect(logged.nested.secretKey).toBe('[REDACTED]')
    expect(logged.nested.webhookHash).toBe('[REDACTED]')
    expect(logged.nested.authorization).toBe('[REDACTED]')
    expect(logged.nested.safeField).toBe('visible')

    spy.mockRestore()
  })
})
