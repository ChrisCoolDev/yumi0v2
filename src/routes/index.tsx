import { createFileRoute, redirect } from '@tanstack/react-router'
import { getCurrentSessionFn } from '@/server/auth.functions'

export const Route = createFileRoute('/')({
  beforeLoad: async () => {
    const session = await getCurrentSessionFn()

    if (!session.user) {
      throw redirect({ to: '/login' })
    }

    if (session.user.platformRole === 'super_admin') {
      throw redirect({ to: '/admin' })
    }

    if (session.memberships.length === 1) {
      throw redirect({
        to: '/store/$slug',
        params: { slug: session.memberships[0].slug },
      })
    }

    throw redirect({ to: '/select-store' })
  },
  component: () => null,
})
