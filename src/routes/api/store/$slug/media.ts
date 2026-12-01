import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import {
  handleTenantMediaUpload,
  MAX_MULTIPART_UPLOAD_BYTES,
} from '@/lib/media-storage'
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

        const contentLengthHeader = request.headers.get('content-length')
        const contentLength = contentLengthHeader ? Number(contentLengthHeader) : Number.NaN
        if (Number.isFinite(contentLength) && contentLength > MAX_MULTIPART_UPLOAD_BYTES) {
          return Response.json(
            { error: 'Image trop volumineuse (maximum 2 Mo)' },
            { status: 413 },
          )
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
