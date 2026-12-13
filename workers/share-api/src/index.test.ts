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

function getShare(id: string) {
  return worker.fetch(new Request(`https://share-api.test/share/${id}`), env)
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

    // Simulate a GET that already read the KV value before deletion.
    const response = await stub.fetch('https://counter/claim', {
      method: 'POST',
      body: JSON.stringify({
        initialCount: share.accessCount,
        expiresAt: new Date(share.expiresAt).getTime(),
      }),
    })
    expect(await response.json()).toEqual({
      allowed: false,
      reason: 'revoked',
    })

    await env.SHARES.delete(id)
  })
})
