import { describe, expect, it } from 'vitest'
import {
  canAccessMerchant,
  canAccessPlatform,
  validateInvitationRecord,
  type MerchantMembership,
} from '../src/server/rbac'

describe('RBAC & invitation policy', () => {
  const memberships: MerchantMembership[] = [
    {
      merchantId: 'm_1',
      slug: 'resto-akwa',
      name: 'Resto Akwa',
      role: 'owner',
      status: 'active',
      testMode: true,
    },
    {
      merchantId: 'm_2',
      slug: 'grill-bonapriso',
      name: 'Grill Bonapriso',
      role: 'manager',
      status: 'onboarding',
      testMode: true,
    },
  ]

  it('allows platform access only for super_admin', () => {
    expect(canAccessPlatform('super_admin')).toBe(true)
    expect(canAccessPlatform('user')).toBe(false)
    expect(canAccessPlatform(null)).toBe(false)
    expect(canAccessPlatform(undefined)).toBe(false)
  })

  it('enforces strict tenant isolation for regular users', () => {
    expect(
      canAccessMerchant({
        platformRole: 'user',
        memberships,
        targetSlug: 'resto-akwa',
      }),
    ).toEqual({
      allowed: true,
      effectiveRole: 'owner',
      membership: memberships[0],
    })

    // Cross-tenant access to another store must be denied
    expect(
      canAccessMerchant({
        platformRole: 'user',
        memberships,
        targetSlug: 'other-store',
      }),
    ).toEqual({
      allowed: false,
      effectiveRole: null,
      membership: null,
    })

    // Manager denied when owner-only role is required
    expect(
      canAccessMerchant({
        platformRole: 'user',
        memberships,
        targetSlug: 'grill-bonapriso',
        allowedRoles: ['owner'],
      }),
    ).toEqual({
      allowed: false,
      effectiveRole: 'manager',
      membership: memberships[1],
    })
  })

  it('allows super_admin access across any merchant store', () => {
    expect(
      canAccessMerchant({
        platformRole: 'super_admin',
        memberships: [],
        targetSlug: 'any-merchant-slug',
        allowedRoles: ['owner'],
      }),
    ).toEqual({
      allowed: true,
      effectiveRole: 'super_admin',
      membership: null,
    })
  })

  it('validates invitation expiration and single-use acceptance', () => {
    const now = new Date('2026-11-23T12:00:00Z')
    const future = new Date('2026-11-24T12:00:00Z')
    const past = new Date('2026-11-22T12:00:00Z')

    expect(validateInvitationRecord(null, now)).toEqual({
      valid: false,
      reason: 'not_found',
    })
    expect(validateInvitationRecord({ expiresAt: future, acceptedAt: now }, now)).toEqual({
      valid: false,
      reason: 'already_accepted',
    })
    expect(validateInvitationRecord({ expiresAt: past, acceptedAt: null }, now)).toEqual({
      valid: false,
      reason: 'expired',
    })
    expect(validateInvitationRecord({ expiresAt: future, acceptedAt: null }, now)).toEqual({
      valid: true,
    })
  })
})
