import { env as runtimeEnv } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import worker, { type Env } from './index'

const env = runtimeEnv as unknown as Env

function makeShare(id: string, values: Partial<SharedViewForTest> = {}) {
  return {
    id,
    name: 'Access counter test',
    bookmarks: [{ title: 'Example', url: 'https://example.com' }],
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    accessCount: 0,
    ...values,
  }
}

interface SharedViewForTest {
  maxAccess?: number
  accessCount: number
  expiresAt: string
}

async function putShare(share: ReturnType<typeof makeShare>) {
  await env.SHARES.put(share.id, JSON.stringify(share), {
    expirationTtl: 120,
  })
}

const request = (url: string, method: string, body?: unknown) =>
  new Request(`https://share-api.test${url}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(method === 'POST' && url === '/share'
        ? { 'X-BookmarkHub-Share-Version': '2' }
        : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })

function getShare(id: string) {
  return worker.fetch(request(`/share/${id}`, 'GET'), env)
}

describe('share access limits in the Workers runtime', () => {
  it('grants at most maxAccess for concurrent requests through the real DO binding', async () => {
    const id = `concurrent-${crypto.randomUUID()}`
    await putShare(makeShare(id, { maxAccess: 10 }))

    const responses = await Promise.all(
      Array.from({ length: 60 }, () => getShare(id))
    )
    const granted = responses.filter((response) => response.status === 200)
    const rejected = responses.filter((response) => response.status === 404)

    expect(granted).toHaveLength(10)
    expect(rejected).toHaveLength(50)
    const counts = await Promise.all(
      granted.map(async (response) => {
        const share = (await response.json()) as { accessCount: number }
        return share.accessCount
      })
    )
    expect(counts.sort((a, b) => a - b)).toEqual(
      Array.from({ length: 10 }, (_, index) => index + 1)
    )
    expect(await env.SHARES.get(id)).toBeNull()
  })

  it('seeds the durable counter from a share created before deployment', async () => {
    const id = `legacy-${crypto.randomUUID()}`
    await putShare(makeShare(id, { maxAccess: 5, accessCount: 4 }))

    const response = await getShare(id)
    expect(response.status).toBe(200)
    expect(
      ((await response.json()) as { accessCount: number }).accessCount
    ).toBe(5)
    expect((await getShare(id)).status).toBe(404)
  })

  it('rejects a stale KV read after a Durable Object revoke tombstone', async () => {
    const id = `revoked-${crypto.randomUUID()}`
    const share = makeShare(id)
    await putShare(share)

    const stub = env.SHARE_ACCESS_COUNTERS.getByName(id)
    await stub.revoke(new Date(share.expiresAt).getTime())
    const response = await stub.fetch('https://counter/claim', {
      method: 'POST',
      body: JSON.stringify({
        initialCount: share.accessCount,
        expiresAt: new Date(share.expiresAt).getTime(),
      }),
    })
    expect(await response.json()).toEqual({ allowed: false, reason: 'revoked' })
    await env.SHARES.delete(id)
  })
})

describe('share owner revocation capability', () => {
  it('advertises versioned revocation support', async () => {
    const response = await worker.fetch(request('/capabilities', 'GET'), env)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ apiVersion: 2, ownerRevocation: true })
  })

  it('returns a one-time owner secret and never exposes its hash publicly', async () => {
    const createResponse = await worker.fetch(
      request('/share', 'POST', {
        name: 'Private collection',
        bookmarks: [{ title: 'Example', url: 'https://example.com' }],
      }),
      env
    )
    expect(createResponse.status).toBe(201)
    const created = (await createResponse.json()) as {
      id: string
      ownerSecret: string
    }
    expect(created.ownerSecret).toHaveLength(32)

    const persistedBeforeGet = JSON.parse((await env.SHARES.get(created.id))!)
    expect(persistedBeforeGet.ownerSecretHash).toBeTruthy()
    expect(persistedBeforeGet.ownerSecretHash).not.toBe(created.ownerSecret)

    const getResponse = await getShare(created.id)
    const publicShare = (await getResponse.json()) as Record<string, unknown>
    expect(getResponse.status).toBe(200)
    expect(publicShare).not.toHaveProperty('ownerSecret')
    expect(publicShare).not.toHaveProperty('ownerSecretHash')
    expect(JSON.parse((await env.SHARES.get(created.id))!).ownerSecretHash).toBe(
      persistedBeforeGet.ownerSecretHash
    )
  })

  it('requires the matching owner secret to revoke a share', async () => {
    const createdResponse = await worker.fetch(
      request('/share', 'POST', {
        name: 'Revocable collection',
        bookmarks: [{ title: 'Example', url: 'https://example.com' }],
      }),
      env
    )
    const created = (await createdResponse.json()) as {
      id: string
      ownerSecret: string
    }

    const withoutSecret = await worker.fetch(
      request(`/share/${created.id}`, 'DELETE'),
      env
    )
    expect(withoutSecret.status).toBe(401)
    expect(await env.SHARES.get(created.id)).not.toBeNull()

    const wrongSecret = await worker.fetch(
      request(`/share/${created.id}`, 'DELETE', {
        ownerSecret: 'wrong-secret-value-over-20-chars',
      }),
      env
    )
    expect(wrongSecret.status).toBe(401)
    expect(await env.SHARES.get(created.id)).not.toBeNull()

    const revoked = await worker.fetch(
      request(`/share/${created.id}`, 'DELETE', {
        ownerSecret: created.ownerSecret,
      }),
      env
    )
    expect(revoked.status).toBe(200)
    expect(await env.SHARES.get(created.id)).toBeNull()
    expect((await getShare(created.id)).status).toBe(404)
  })

  it('rejects legacy clients before they can create unrevocable links', async () => {
    const response = await worker.fetch(
      new Request('https://share-api.test/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Old client',
          bookmarks: [{ title: 'Example', url: 'https://example.com' }],
        }),
      }),
      env
    )
    expect(response.status).toBe(426)
  })

  it('does not make existing shares deletable by public ID', async () => {
    const id = `legacy-owner-${crypto.randomUUID()}`
    const legacy = makeShare(id)
    await putShare(legacy)

    const response = await worker.fetch(
      request(`/share/${id}`, 'DELETE', {
        ownerSecret: 'any-secret-value-over-20-chars',
      }),
      env
    )
    expect(response.status).toBe(409)
    expect(await env.SHARES.get(id)).not.toBeNull()
    await env.SHARES.delete(id)
  })
})
