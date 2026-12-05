import { nanoid } from 'nanoid'
import { DurableObject } from 'cloudflare:workers'

export interface Env {
  SHARES: KVNamespace
  SHARE_ACCESS_COUNTERS: DurableObjectNamespace<ShareAccessCounter>
  CORS_ORIGIN: string
}

interface AccessCounterState {
  count: number
  expiresAt: number
  revoked?: boolean
}

type AccessClaim =
  | { allowed: true; count: number; reachedLimit: boolean }
  | { allowed: false; reason: 'limit' | 'expired' | 'revoked' }

/** Serializes access claims for a share because KV cannot do atomic increments. */
export class ShareAccessCounter extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (request.method !== 'POST' || url.pathname !== '/claim') {
      return Response.json({ error: 'Not found' }, { status: 404 })
    }

    const input = (await request.json()) as {
      maxAccess?: number
      initialCount: number
      expiresAt: number
    }
    if (
      (input.maxAccess !== undefined &&
        (!Number.isInteger(input.maxAccess) || input.maxAccess < 1)) ||
      !Number.isInteger(input.initialCount) ||
      input.initialCount < 0 ||
      !Number.isFinite(input.expiresAt)
    ) {
      return Response.json({ error: 'Invalid access claim' }, { status: 400 })
    }

    const result = await this.ctx.storage.transaction<AccessClaim>(
      async (transaction) => {
        const current = await transaction.get<AccessCounterState>('state')
        if (current?.revoked) return { allowed: false, reason: 'revoked' }
        if (Date.now() >= input.expiresAt) {
          await transaction.delete('state')
          await transaction.deleteAlarm()
          return { allowed: false, reason: 'expired' }
        }

        // Seed the durable count from KV on first use to preserve existing shares.
        const count = current?.count ?? input.initialCount
        if (input.maxAccess !== undefined && count >= input.maxAccess) {
          return { allowed: false, reason: 'limit' }
        }

        const nextCount = count + 1
        await transaction.put<AccessCounterState>('state', {
          count: nextCount,
          expiresAt: current?.expiresAt ?? input.expiresAt,
        })
        if (!current) await transaction.setAlarm(input.expiresAt)
        return {
          allowed: true,
          count: nextCount,
          reachedLimit:
            input.maxAccess !== undefined && nextCount >= input.maxAccess,
        }
      }
    )

    return Response.json(result)
  }

  async revoke(retainUntil?: number): Promise<void> {
    const fallbackExpiry =
      Number.isFinite(retainUntil) && retainUntil! > Date.now()
        ? retainUntil!
        : Date.now() + 10 * 365 * 24 * 60 * 60 * 1000
    await this.ctx.storage.transaction(async (transaction) => {
      const current = await transaction.get<AccessCounterState>('state')
      const currentExpiry = current?.expiresAt
      const expiresAt =
        currentExpiry && currentExpiry > Date.now()
          ? Math.min(currentExpiry, fallbackExpiry)
          : fallbackExpiry
      await transaction.put<AccessCounterState>('state', {
        count: current?.count ?? 0,
        expiresAt,
        revoked: true,
      })
      await transaction.setAlarm(expiresAt)
    })
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll()
  }
}

interface SharedBookmark {
  title: string
  url: string
  author?: string
  description?: string
  content?: string
  tags?: string[]
  profileImage?: string
  images?: string[]
  hasVideo?: boolean
}

interface SharedCollection {
  id: string
  name: string
  description?: string
  bookmarks: SharedBookmark[]
  createdAt: string
  expiresAt: string
  maxAccess?: number
  accessCount: number
  /** Hash of a private revocation secret. Never returned from GET /share/:id. */
  ownerSecretHash?: string
}

interface CreateShareRequest {
  name: string
  description?: string
  bookmarks: SharedBookmark[]
  expiryDays?: number
  maxAccess?: number
}

const ALLOWED_ORIGINS = [
  'https://bookmarkhub.app',
  'http://localhost:5173',
  'https://localhost:5173',
]

// Helper to resolve allowed origin from request
function resolveOrigin(requestOrigin: string | null, fallback: string): string {
  if (requestOrigin && ALLOWED_ORIGINS.includes(requestOrigin)) {
    return requestOrigin
  }
  return fallback
}

// Helper to create CORS headers
function corsHeaders(origin: string): HeadersInit {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, X-BookmarkHub-Share-Version',
    'Access-Control-Max-Age': '86400',
  }
}

// Helper to create JSON response
function jsonResponse(data: unknown, status: number, origin: string): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(origin),
    },
  })
}

// Calculate expiry date
function calculateExpiryDate(expiryDays?: number): string {
  if (!expiryDays) {
    // Default to 30 days if not specified, or 10 years for "never"
    const date = new Date()
    date.setFullYear(date.getFullYear() + 10)
    return date.toISOString()
  }
  const date = new Date()
  date.setDate(date.getDate() + expiryDays)
  return date.toISOString()
}

// Check if share is expired
function isExpired(expiresAt: string): boolean {
  return new Date(expiresAt) < new Date()
}

async function claimShareAccess(
  env: Env,
  id: string,
  collection: SharedCollection
): Promise<AccessClaim> {
  const stub = env.SHARE_ACCESS_COUNTERS.get(
    env.SHARE_ACCESS_COUNTERS.idFromName(id)
  )
  const response = await stub.fetch('https://share-access-counter/claim', {
    method: 'POST',
    body: JSON.stringify({
      maxAccess: collection.maxAccess,
      initialCount: collection.accessCount,
      expiresAt: new Date(collection.expiresAt).getTime(),
    }),
  })
  if (!response.ok) throw new Error('Failed to claim shared collection access')
  return (await response.json()) as AccessClaim
}

async function revokeShareAccess(env: Env, id: string): Promise<void> {
  const stub = env.SHARE_ACCESS_COUNTERS.get(
    env.SHARE_ACCESS_COUNTERS.idFromName(id)
  )
  let expiresAt: number | undefined
  const storedShare = await env.SHARES.get(id)
  if (storedShare) {
    try {
      const share = JSON.parse(storedShare) as Partial<SharedCollection>
      const parsedExpiry = new Date(share.expiresAt || '').getTime()
      if (Number.isFinite(parsedExpiry)) expiresAt = parsedExpiry
    } catch {
      // Revoke the counter even when the KV record is unreadable.
    }
  }
  await stub.revoke(expiresAt)
}

async function hashOwnerSecret(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(secret)
  )
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')
}

// Sanitize bookmark data to prevent XSS
function sanitizeBookmark(bookmark: SharedBookmark): SharedBookmark {
  return {
    title: String(bookmark.title || '').slice(0, 500),
    url: String(bookmark.url || '').slice(0, 2000),
    author: bookmark.author ? String(bookmark.author).slice(0, 200) : undefined,
    description: bookmark.description
      ? String(bookmark.description).slice(0, 1000)
      : undefined,
    tags: bookmark.tags
      ? bookmark.tags.slice(0, 20).map((t) => String(t).slice(0, 50))
      : undefined,
    profileImage: bookmark.profileImage
      ? String(bookmark.profileImage).slice(0, 500)
      : undefined,
    content: bookmark.content
      ? String(bookmark.content).slice(0, 5000)
      : undefined,
    images: bookmark.images
      ? bookmark.images.slice(0, 10).map((img) => String(img).slice(0, 500))
      : undefined,
    hasVideo: bookmark.hasVideo || undefined,
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname
    const origin = resolveOrigin(
      request.headers.get('Origin'),
      env.CORS_ORIGIN || '*'
    )

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(origin),
      })
    }

    if (request.method === 'GET' && path === '/capabilities') {
      return jsonResponse(
        { apiVersion: 2, ownerRevocation: true },
        200,
        origin
      )
    }

    // POST /share - Create new share
    if (request.method === 'POST' && path === '/share') {
      try {
        if (request.headers.get('X-BookmarkHub-Share-Version') !== '2') {
          return jsonResponse(
            {
              error: 'Update BookmarkHub before creating new share links',
              code: 'CLIENT_UPDATE_REQUIRED',
            },
            426,
            origin
          )
        }
        const body = (await request.json()) as CreateShareRequest

        // Validate request
        if (!body.name || !body.bookmarks || body.bookmarks.length === 0) {
          return jsonResponse(
            {
              error: 'Name and bookmarks are required',
              code: 'VALIDATION_ERROR',
            },
            400,
            origin
          )
        }

        // Limit bookmarks to prevent abuse
        if (body.bookmarks.length > 500) {
          return jsonResponse(
            {
              error: 'Maximum 500 bookmarks allowed',
              code: 'VALIDATION_ERROR',
            },
            400,
            origin
          )
        }

        // Generate unique ID
        const id = nanoid(12)
        // The owner secret is a separate, one-time capability. The public
        // share ID alone must never authorize revocation.
        const ownerSecret = nanoid(32)

        // Create shared collection
        const sharedCollection: SharedCollection = {
          id,
          name: String(body.name).slice(0, 200),
          description: body.description
            ? String(body.description).slice(0, 1000)
            : undefined,
          bookmarks: body.bookmarks.map(sanitizeBookmark),
          createdAt: new Date().toISOString(),
          expiresAt: calculateExpiryDate(body.expiryDays),
          maxAccess: body.maxAccess,
          accessCount: 0,
          ownerSecretHash: await hashOwnerSecret(ownerSecret),
        }

        // Calculate TTL for KV (in seconds)
        const ttlSeconds = body.expiryDays
          ? body.expiryDays * 24 * 60 * 60
          : 10 * 365 * 24 * 60 * 60 // 10 years for "never"

        // Store in KV
        await env.SHARES.put(id, JSON.stringify(sharedCollection), {
          expirationTtl: ttlSeconds,
        })

        return jsonResponse(
          {
            id,
            expiresAt: sharedCollection.expiresAt,
            ownerSecret,
          },
          201,
          origin
        )
      } catch (error) {
        console.error('Error creating share:', error)
        return jsonResponse(
          { error: 'Failed to create share', code: 'SERVER_ERROR' },
          500,
          origin
        )
      }
    }

    // GET /share/:id - Get shared collection
    if (request.method === 'GET' && path.startsWith('/share/')) {
      const id = path.replace('/share/', '')

      if (!id || id.length < 8) {
        return jsonResponse(
          { error: 'Invalid share ID', code: 'VALIDATION_ERROR' },
          400,
          origin
        )
      }

      try {
        const data = await env.SHARES.get(id)

        if (!data) {
          return jsonResponse(
            { error: 'Share not found or expired', code: 'NOT_FOUND' },
            404,
            origin
          )
        }

        const sharedCollection: SharedCollection = JSON.parse(data)
        // Check if expired by date
        if (isExpired(sharedCollection.expiresAt)) {
          await env.SHARES.delete(id)
          return jsonResponse(
            { error: 'Share has expired', code: 'EXPIRED' },
            404,
            origin
          )
        }

        const claim = await claimShareAccess(env, id, sharedCollection)
        if (!claim.allowed) {
          if (claim.reason === 'limit' || claim.reason === 'expired') {
            await env.SHARES.delete(id)
          }
          const reason = claim.reason
          return jsonResponse(
            {
              error:
                reason === 'limit'
                  ? 'Access limit reached'
                  : reason === 'expired'
                    ? 'Share has expired'
                    : 'Share not found or expired',
              code:
                reason === 'limit'
                  ? 'ACCESS_LIMIT_REACHED'
                  : reason === 'expired'
                    ? 'EXPIRED'
                    : 'NOT_FOUND',
            },
            404,
            origin
          )
        }

        // The Durable Object is authoritative for all access counts and also
        // gates reads against a revoke tombstone. Avoid KV read-modify-write,
        // which can race with DELETE and resurrect removed shares.
        sharedCollection.accessCount = claim.count
        if (claim.reachedLimit) await env.SHARES.delete(id)

        // Do not leak the revocation capability verifier or any owner fields.
        const { ownerSecretHash: _ownerSecretHash, ...publicShare } =
          sharedCollection
        return jsonResponse(publicShare, 200, origin)
      } catch (error) {
        console.error('Error fetching share:', error)
        return jsonResponse(
          { error: 'Failed to fetch share', code: 'SERVER_ERROR' },
          500,
          origin
        )
      }
    }

    // DELETE /share/:id - Revoke shared collection
    if (request.method === 'DELETE' && path.startsWith('/share/')) {
      const id = path.replace('/share/', '')

      if (!id || id.length < 8) {
        return jsonResponse(
          { error: 'Invalid share ID', code: 'VALIDATION_ERROR' },
          400,
          origin
        )
      }

      try {
        const body = (await request.json().catch(() => null)) as {
          ownerSecret?: unknown
        } | null
        if (
          typeof body?.ownerSecret !== 'string' ||
          body.ownerSecret.length < 20
        ) {
          return jsonResponse(
            { error: 'Owner secret is required', code: 'UNAUTHORIZED' },
            401,
            origin
          )
        }

        const data = await env.SHARES.get(id)
        if (!data) {
          return jsonResponse(
            { error: 'Share not found or expired', code: 'NOT_FOUND' },
            404,
            origin
          )
        }
        const sharedCollection: SharedCollection = JSON.parse(data)
        // Older shares have no verifier and cannot safely be revoked by ID.
        // They remain readable until their original expiry or access limit.
        if (!sharedCollection.ownerSecretHash) {
          return jsonResponse(
            {
              error:
                'This share predates owner revocation. Let it expire or create a new share.',
              code: 'OWNER_SECRET_UNAVAILABLE',
            },
            409,
            origin
          )
        }
        const providedHash = await hashOwnerSecret(body.ownerSecret)
        if (providedHash !== sharedCollection.ownerSecretHash) {
          return jsonResponse(
            { error: 'Invalid owner secret', code: 'UNAUTHORIZED' },
            401,
            origin
          )
        }
        // Mark the counter revoked before deleting KV so GETs that already
        // fetched a stale KV value cannot claim another access.
        await revokeShareAccess(env, id)
        await env.SHARES.delete(id)
        return jsonResponse({ success: true }, 200, origin)
      } catch (error) {
        console.error('Error deleting share:', error)
        return jsonResponse(
          { error: 'Failed to revoke share', code: 'SERVER_ERROR' },
          500,
          origin
        )
      }
    }

    // 404 for unknown routes
    return jsonResponse({ error: 'Not found', code: 'NOT_FOUND' }, 404, origin)
  },
}
