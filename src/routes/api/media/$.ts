import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'
import { serveMediaFromBucket } from '@/lib/media-storage'

export const Route = createFileRoute('/api/media/$')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        return serveMediaFromBucket(env.MEDIA_BUCKET, params._splat ?? '')
      },
    },
  },
})
