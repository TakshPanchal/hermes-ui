import { describe, expect, it, vi } from 'vitest'
import { DisconnectedError, type GatewayClientLike } from '../../../src/gateway/client'
import { createProfilesStore } from '../../../src/state/profiles'

function fakeClient() {
  const ready = new Set<() => void>()
  const state = { fail: false }
  const client = {
    status: 'ready',
    request: vi.fn(async () => {
      if (state.fail) throw new DisconnectedError()
      return { profiles: [{ name: 'default', is_default: true }] }
    }),
    onEvent: () => () => undefined,
    onStatus: () => () => undefined,
    onReady: (handler: () => void) => {
      ready.add(handler)
      return () => ready.delete(handler)
    },
  } as unknown as GatewayClientLike
  return { client, state, emitReady: () => ready.forEach(handler => handler()) }
}

const settle = async () => {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('profiles store', () => {
  it('reports a failed first load until a later load succeeds', async () => {
    const fake = fakeClient()
    fake.state.fail = true
    const store = createProfilesStore({ client: fake.client })
    expect(store.loadError()).toBe(false)

    fake.emitReady()
    await settle()
    expect([store.hydrated(), store.loadError()]).toEqual([false, true])

    fake.state.fail = false
    await store.refresh()
    expect([store.hydrated(), store.loadError()]).toEqual([true, false])
    expect(store.list().map(profile => profile.name)).toEqual(['default'])
    store.dispose()
  })

  it('keeps a failed refresh silent once profiles have loaded', async () => {
    const fake = fakeClient()
    const store = createProfilesStore({ client: fake.client })
    await store.refresh()

    fake.state.fail = true
    await expect(store.refresh()).rejects.toBeInstanceOf(DisconnectedError)
    expect([store.hydrated(), store.loadError()]).toEqual([true, false])
    expect(store.list()).toHaveLength(1)
    store.dispose()
  })
})
