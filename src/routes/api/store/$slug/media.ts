import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { handleTenantMediaUpload } from '@/lib/media-storage'
import { requireMerchantAccess } from '@/server/auth-guards'

export const Route = createFileRoute('/api/store/$slug/media')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        let access: Awaited<ReturnType<typeof requireMerchantAccess>>
        try {
          access = await requireMerchantAccess(request.headers, params.slug)
        } catch (err) {
          if (err instanceof Response) {
            return err
          }
          throw err
        }

        let formData: FormData
        try {
          formData = await request.formData()
        } catch {
          return Response.json(
            { error: 'Corps de requête multipart invalide' },
            { status: 400 },
          )
        }

        return handleTenantMediaUpload({
          bucket: env.MEDIA_BUCKET,
          merchantId: access.merchant.id,
          effectiveRole: access.effectiveRole,
          formData,
        })
      },
    },
  },
})
