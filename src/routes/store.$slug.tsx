import * as React from 'react'
import { createFileRoute, Outlet, redirect, useNavigate, useRouter } from '@tanstack/react-router'
import {
  BookOpen,
  CheckCircle2,
  Home,
  MapPin,
  Receipt,
  Settings,
  Terminal,
} from 'lucide-react'
import { AppShell, useToast, type NavItem } from '@/components/ui'
import { signOut } from '@/lib/auth-client'
import { getCurrentSessionFn } from '@/server/auth.functions'
import { canAccessMerchant } from '@/server/rbac'
import { getStoreOverviewFn, toggleStoreTestModeFn } from '@/server/store.functions'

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
  loader: async ({ params }) => {
    return await getStoreOverviewFn({ data: { slug: params.slug } })
  },
  component: StoreLayout,
})

function StoreLayout() {
  const { slug } = Route.useParams()
  const { user, effectiveRole } = Route.useRouteContext()
  const overview = Route.useLoaderData()
  const router = useRouter()
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [search, setSearch] = React.useState('')

  const primaryNav: NavItem[] = [
    { label: 'Accueil', to: '/store/$slug', params: { slug }, icon: Home, exact: true },
    { label: 'Commandes', to: '/store/$slug/orders', params: { slug }, icon: Receipt },
    { label: 'Onboarding', to: '/store/$slug/onboarding', params: { slug }, icon: CheckCircle2 },
    { label: 'Catalogue', to: '/store/$slug/catalog', params: { slug }, icon: BookOpen },
    { label: 'Zones & Livreurs', to: '/store/$slug/delivery', params: { slug }, icon: MapPin },
  ]

  const secondaryNav = {
    title: 'Configuration',
    items: [
      { label: 'Paiements & Bot', to: '/store/$slug/settings', params: { slug }, icon: Settings },
    ],
  }

  const bottomNav: NavItem[] = [
    { label: 'Developers', to: '/store/$slug/developers', params: { slug }, icon: Terminal },
  ]

  const handleToggleTestMode = async (next: boolean) => {
    try {
      await toggleStoreTestModeFn({ data: { slug, testMode: next } })
      showToast(next ? 'Mode Test (Sandbox) active.' : 'Mode Live active.')
      await router.invalidate()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action reservee au proprietaire.', 'error')
    }
  }

  const handleSignOut = async () => {
    await signOut()
    await navigate({ to: '/login' })
  }

  return (
    <AppShell
      workspaceName={overview.merchant.name}
      workspaceSubtitle={`/${slug}`}
      workspaceSwitcherHref="/select-store"
      primaryNav={primaryNav}
      secondaryNav={secondaryNav}
      bottomNav={bottomNav}
      userEmail={user.email}
      userRoleLabel={effectiveRole === 'super_admin' ? 'Support Plateforme' : effectiveRole}
      testMode={overview.merchant.testMode}
      onToggleTestMode={
        effectiveRole === 'owner' || effectiveRole === 'super_admin'
          ? handleToggleTestMode
          : undefined
      }
      searchPlaceholder="Rechercher une commande, un produit..."
      searchValue={search}
      onSearchChange={setSearch}
      onSignOut={handleSignOut}
    >
      <Outlet />
    </AppShell>
  )
}
