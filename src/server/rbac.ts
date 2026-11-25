export type PlatformRole = 'super_admin' | 'user'
export type MerchantRole = 'owner' | 'manager'

export interface MerchantMembership {
  merchantId: string
  slug: string
  name: string
  role: MerchantRole
  status: string
  testMode: boolean
}

export function canAccessPlatform(platformRole: string | null | undefined): boolean {
  return platformRole === 'super_admin'
}

export function canAccessMerchant(params: {
  platformRole?: string | null
  memberships: MerchantMembership[]
  targetSlug: string
  allowedRoles?: MerchantRole[]
}): {
  allowed: boolean
  effectiveRole: 'super_admin' | MerchantRole | null
  membership: MerchantMembership | null
} {
  const { platformRole, memberships, targetSlug, allowedRoles } = params

  if (platformRole === 'super_admin') {
    const matched = memberships.find((m) => m.slug === targetSlug) ?? null
    return {
      allowed: true,
      effectiveRole: 'super_admin',
      membership: matched,
    }
  }

  const membership = memberships.find((m) => m.slug === targetSlug) ?? null
  if (!membership) {
    return {
      allowed: false,
      effectiveRole: null,
      membership: null,
    }
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(membership.role)) {
    return {
      allowed: false,
      effectiveRole: membership.role,
      membership,
    }
  }

  return {
    allowed: true,
    effectiveRole: membership.role,
    membership,
  }
}

export function validateInvitationRecord(
  inv: { expiresAt: Date; acceptedAt: Date | null } | null | undefined,
  now: Date = new Date(),
):
  | { valid: true }
  | { valid: false; reason: 'not_found' | 'already_accepted' | 'expired' } {
  if (!inv) {
    return { valid: false, reason: 'not_found' }
  }
  if (inv.acceptedAt !== null) {
    return { valid: false, reason: 'already_accepted' }
  }
  if (inv.expiresAt.getTime() <= now.getTime()) {
    return { valid: false, reason: 'expired' }
  }
  return { valid: true }
}
