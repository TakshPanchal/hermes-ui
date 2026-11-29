import { describe, expect, it, vi } from 'vitest'
import type { GatewayClientLike } from '../../../src/gateway/client'
import type { ModelOptionsResult } from '../../../src/gateway/contract'
import { createModelsStore, flattenModels, reasoningLevels } from '../../../src/state/models'

const result: ModelOptionsResult = {
  provider: 'one',
  model: 'fast',
  providers: [
    { slug: 'one', name: 'One', models: ['fast', 'hidden'], unavailable_models: ['hidden'], capabilities: { fast: { fast: true, reasoning: false } } },
    { slug: 'two', name: 'Two', models: ['deep'], capabilities: { deep: { fast: false, reasoning: true, can_disable_reasoning: false } } },
  ],
}

describe('model helpers', () => {
  it('flattens available models in server order and derives reasoning levels', () => {
    expect(flattenModels(result)).toEqual([
      { model: 'fast', provider: 'one', providerName: 'One' },
      { model: 'deep', provider: 'two', providerName: 'Two' },
    ])
    expect(reasoningLevels(result, { model: 'fast', provider: 'one' })).toBeNull()
    expect(reasoningLevels(result, { model: 'deep', provider: 'two' })?.includes('none')).toBe(false)
  })

  it('offers all levels when the selection or model options are absent', () => {
    expect(reasoningLevels(undefined, { model: 'fast', provider: 'one' })).toContain('none')
    expect(reasoningLevels(result, null)).toContain('ultra')
    expect(reasoningLevels(result, { model: 'unknown', provider: 'one' })).toContain('none')
  })

  it('loads model options once on the first ready event', async () => {
    const ready = new Set<() => void>()
    const request = vi.fn().mockResolvedValue(result)
    const client = {
      status: 'connecting',
      request,
      onEvent: () => () => undefined,
      onStatus: () => () => undefined,
      onReady: (handler: () => void) => { ready.add(handler); return () => ready.delete(handler) },
    } as unknown as GatewayClientLike
    const store = createModelsStore({ client })

    for (const handler of ready) handler()
    for (const handler of ready) handler()
    await Promise.resolve()

    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith('model.options', {})
    expect(store.choices()).toEqual([{ model: 'fast', provider: 'one', providerName: 'One' }, { model: 'deep', provider: 'two', providerName: 'Two' }])
    expect(store.defaultSelection()).toEqual({ model: 'fast', provider: 'one' })
  })

  it('retries model options after a ready-triggered rejection without an unhandled promise', async () => {
    const ready = new Set<() => void>()
    const request = vi.fn().mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue(result)
    const client = {
      status: 'connecting',
      request,
      onEvent: () => () => undefined,
      onStatus: () => () => undefined,
      onReady: (handler: () => void) => { ready.add(handler); return () => ready.delete(handler) },
    } as unknown as GatewayClientLike
    const store = createModelsStore({ client })

    for (const handler of ready) handler()
    await Promise.resolve()
    await Promise.resolve()
    await store.load()

    expect(store.defaultSelection()).toEqual({ model: 'fast', provider: 'one' })
  })
})
