import * as React from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { LogOut, Menu, Search, Store, X } from 'lucide-react'
import { Badge } from './Badge'

export interface NavItem {
  label: string
  to: string
  params?: Record<string, string>
  icon: React.ComponentType<{ className?: string }>
  exact?: boolean
}

export interface AppShellProps {
  workspaceName: string
  workspaceSubtitle?: string
  workspaceSwitcherHref?: string
  primaryNav: NavItem[]
  secondaryNav?: { title: string; items: NavItem[] }
  bottomNav?: NavItem[]
  userEmail: string
  userRoleLabel: string
  testMode?: boolean
  onToggleTestMode?: (next: boolean) => void
  searchPlaceholder?: string
  searchValue?: string
  onSearchChange?: (value: string) => void
  onSignOut: () => void
  children: React.ReactNode
}

export function AppShell({
  workspaceName,
  workspaceSubtitle,
  workspaceSwitcherHref,
  primaryNav,
  secondaryNav,
  bottomNav,
  userEmail,
  userRoleLabel,
  testMode = false,
  onToggleTestMode,
  searchPlaceholder = 'Rechercher...',
  searchValue = '',
  onSearchChange,
  onSignOut,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = React.useState(false)
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  const isActive = (item: NavItem) => {
    let resolved = item.to
    if (item.params) {
      for (const [k, v] of Object.entries(item.params)) {
        resolved = resolved.replace(`$${k}`, v)
      }
    }
    if (item.exact) return pathname === resolved
    return pathname === resolved || pathname.startsWith(`${resolved}/`)
  }

  const renderNavLink = (item: NavItem) => {
    const Icon = item.icon
    const active = isActive(item)
    return (
      <Link
        key={item.to + item.label}
        to={item.to as never}
        params={item.params as never}
        onClick={() => setMobileOpen(false)}
        className={[
          'flex items-center gap-2.5 rounded-[4px] px-2.5 py-1.5 text-[13px] font-medium transition-colors',
          active
            ? 'bg-[#EEF2FF] text-[#635BFF]'
            : 'text-[#444444] hover:bg-[#F7F9FC] hover:text-[#1A1F36]',
        ].join(' ')}
      >
        <Icon className={['h-4 w-4 shrink-0', active ? 'text-[#635BFF]' : 'text-[#697386]'].join(' ')} />
        <span className="truncate">{item.label}</span>
      </Link>
    )
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white px-3 py-4">
      <div className="space-y-6">
        {/* Workspace Header */}
        <div className="flex items-center justify-between gap-2 px-1.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[#1A1F36] text-white">
              <Store className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-[#1A1F36] leading-tight">
                {workspaceName}
              </p>
              {workspaceSubtitle && (
                <p className="truncate text-[11px] text-[#697386]">{workspaceSubtitle}</p>
              )}
            </div>
          </div>
          {workspaceSwitcherHref && (
            <Link
              to={workspaceSwitcherHref as never}
              className="rounded px-1.5 py-0.5 text-[11px] font-medium text-[#635BFF] hover:bg-[#EEF2FF]"
            >
              Changer
            </Link>
          )}
        </div>

        {/* Primary Nav */}
        <nav className="space-y-0.5">{primaryNav.map(renderNavLink)}</nav>

        {/* Secondary Nav Group */}
        {secondaryNav && secondaryNav.items.length > 0 && (
          <div className="space-y-1.5">
            <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#697386]">
              {secondaryNav.title}
            </p>
            <nav className="space-y-0.5">{secondaryNav.items.map(renderNavLink)}</nav>
          </div>
        )}
      </div>

      {/* Bottom Footer */}
      <div className="space-y-2 border-t border-[#E5E7EB] pt-3">
        {bottomNav && bottomNav.length > 0 && (
          <nav className="space-y-0.5">{bottomNav.map(renderNavLink)}</nav>
        )}

        <div className="flex items-center justify-between gap-2 rounded-[4px] bg-[#F7F9FC] px-2.5 py-2">
          <div className="min-w-0">
            <p className="truncate text-[12px] font-medium text-[#1A1F36]">{userEmail}</p>
            <p className="text-[11px] text-[#697386]">{userRoleLabel}</p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            title="Se deconnecter"
            className="rounded p-1.5 text-[#697386] hover:bg-white hover:text-[#1A1F36] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="flex h-screen overflow-hidden bg-white text-[#444444]">
      {/* Mobile Drawer Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#0A2540]/30 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar Desktop + Mobile */}
      <aside
        className={[
          'fixed inset-y-0 left-0 z-50 w-[232px] shrink-0 border-r border-[#E5E7EB] bg-white transition-transform duration-200 md:static md:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        ].join(' ')}
      >
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Fermer le menu"
          className="absolute right-2 top-3 rounded p-1 text-[#697386] md:hidden"
        >
          <X className="h-4 w-4" />
        </button>
        {sidebarContent}
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Topbar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#E5E7EB] bg-white px-4 sm:px-6">
          <div className="flex flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Ouvrir le menu"
              className="rounded p-1.5 text-[#697386] hover:bg-[#F7F9FC] md:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A3ACBA]" />
              <input
                type="search"
                value={searchValue}
                onChange={(e) => onSearchChange?.(e.target.value)}
                placeholder={searchPlaceholder}
                className="h-8 w-full rounded-[6px] border border-transparent bg-[#F7F9FC] pl-8 pr-3 text-[13px] text-[#1A1F36] placeholder:text-[#A3ACBA] focus:border-[#E5E7EB] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            {onToggleTestMode ? (
              <button
                type="button"
                role="switch"
                aria-checked={testMode}
                onClick={() => onToggleTestMode(!testMode)}
                className="inline-flex items-center gap-2 text-[12px] font-medium text-[#444444] cursor-pointer"
              >
                <span>Mode Test</span>
                <span
                  className={[
                    'relative inline-flex h-4 w-7 items-center rounded-full transition-colors',
                    testMode ? 'bg-[#A82C00]' : 'bg-[#CBD5E1]',
                  ].join(' ')}
                >
                  <span
                    className={[
                      'inline-block h-3 w-3 transform rounded-full bg-white transition-transform',
                      testMode ? 'translate-x-3.5' : 'translate-x-0.5',
                    ].join(' ')}
                  />
                </span>
              </button>
            ) : (
              testMode && <Badge variant="warning">Mode Test</Badge>
            )}
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto bg-white px-4 py-6 sm:px-8">{children}</main>
      </div>
    </div>
  )
}
