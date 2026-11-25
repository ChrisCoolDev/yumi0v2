import * as React from 'react'
import { createFileRoute, Outlet, redirect, useNavigate } from '@tanstack/react-router'
import { Home, MailPlus, Store, Terminal } from 'lucide-react'
import { AppShell, type NavItem } from '@/components/ui'
import { signOut } from '@/lib/auth-client'
import { getCurrentSessionFn } from '@/server/auth.functions'
import { canAccessPlatform } from '@/server/rbac'

export const Route = createFileRoute('/admin')({
  beforeLoad: async () => {
    const session = await getCurrentSessionFn()
    if (!session.user) {
      throw redirect({ to: '/login' })
    }
    if (!canAccessPlatform(session.user.platformRole)) {
      throw redirect({ to: '/select-store' })
    }
    return { user: session.user }
  },
  component: AdminLayout,
})

function AdminLayout() {
  const { user } = Route.useRouteContext()
  const navigate = useNavigate()
  const [search, setSearch] = React.useState('')

  const primaryNav: NavItem[] = [
    { label: "Vue d'ensemble", to: '/admin', icon: Home, exact: true },
    { label: 'Commercants', to: '/admin', icon: Store },
    { label: 'Invitations', to: '/admin', icon: MailPlus },
  ]

  const bottomNav: NavItem[] = [
    { label: 'Developers', to: '/admin', icon: Terminal },
  ]

  const handleSignOut = async () => {
    await signOut()
    await navigate({ to: '/login' })
  }

  return (
    <AppShell
      workspaceName="Shoper Platform"
      workspaceSubtitle="Super Admin"
      workspaceSwitcherHref="/select-store"
      primaryNav={primaryNav}
      bottomNav={bottomNav}
      userEmail={user.email}
      userRoleLabel="Super Admin"
      searchPlaceholder="Rechercher un commercant, un slug..."
      searchValue={search}
      onSearchChange={setSearch}
      onSignOut={handleSignOut}
    >
      <Outlet />
    </AppShell>
  )
}
