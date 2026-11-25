import * as React from 'react'
import { createFileRoute, Outlet, redirect, useNavigate } from '@tanstack/react-router'
import {
  BookOpen,
  Home,
  MapPin,
  Settings,
  ShoppingBag,
  Terminal,
} from 'lucide-react'
import { AppShell, type NavItem } from '@/components/ui'
import { signOut } from '@/lib/auth-client'
import { getCurrentSessionFn } from '@/server/auth.functions'
import { canAccessMerchant } from '@/server/rbac'

export const Route = createFileRoute('/store/$slug')({
  beforeLoad: async ({ params }) => {
    const session = await getCurrentSessionFn()
    if (!session.user) {
      throw redirect({ to: '/login' })
    }

    const access = canAccessMerchant({
      platformRole: session.user.platformRole,
      memberships: session.memberships,
      targetSlug: params.slug,
    })

    if (!access.allowed || !access.effectiveRole) {
      throw redirect({ to: '/select-store' })
    }

    return {
      user: session.user,
      membership: access.membership,
      effectiveRole: access.effectiveRole,
    }
  },
  component: StoreLayout,
})

function StoreLayout() {
  const { slug } = Route.useParams()
  const { user, membership, effectiveRole } = Route.useRouteContext()
  const navigate = useNavigate()
  const [search, setSearch] = React.useState('')
  const [testMode, setTestMode] = React.useState(membership?.testMode ?? true)

  const primaryNav: NavItem[] = [
    { label: 'Accueil', to: '/store/$slug', params: { slug }, icon: Home, exact: true },
    { label: 'Commandes', to: '/store/$slug', params: { slug }, icon: ShoppingBag },
    { label: 'Catalogue', to: '/store/$slug', params: { slug }, icon: BookOpen },
    { label: 'Zones & Livreurs', to: '/store/$slug', params: { slug }, icon: MapPin },
  ]

  const secondaryNav = {
    title: 'Configuration',
    items: [
      { label: 'Paiements & Bot', to: '/store/$slug', params: { slug }, icon: Settings },
    ],
  }

  const bottomNav: NavItem[] = [
    { label: 'Developers', to: '/store/$slug', params: { slug }, icon: Terminal },
  ]

  const handleSignOut = async () => {
    await signOut()
    await navigate({ to: '/login' })
  }

  return (
    <AppShell
      workspaceName={membership?.name ?? slug}
      workspaceSubtitle={`/${slug}`}
      workspaceSwitcherHref="/select-store"
      primaryNav={primaryNav}
      secondaryNav={secondaryNav}
      bottomNav={bottomNav}
      userEmail={user.email}
      userRoleLabel={effectiveRole === 'super_admin' ? 'Support Plateforme' : effectiveRole}
      testMode={testMode}
      onToggleTestMode={setTestMode}
      searchPlaceholder="Rechercher une commande, un produit..."
      searchValue={search}
      onSearchChange={setSearch}
      onSignOut={handleSignOut}
    >
      <Outlet />
    </AppShell>
  )
}
