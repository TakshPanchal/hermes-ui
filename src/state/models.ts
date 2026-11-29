import { createSignal } from 'solid-js'
import type { GatewayClientLike } from '../gateway/client'
import type { ModelOptionsResult } from '../gateway/contract'
import type { ModelSelection } from './types'

export const REASONING_LEVELS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const

export interface ModelChoice {
  model: string
  provider: string
  providerName: string
}

export function flattenModels(result: ModelOptionsResult): ModelChoice[] {
  return result.providers.flatMap(provider => (provider.models ?? [])
    .filter(model => !provider.unavailable_models?.includes(model))
    .map(model => ({ model, provider: provider.slug, providerName: provider.name })))
}

export function reasoningLevels(result: ModelOptionsResult | undefined, sel: ModelSelection | null): readonly string[] | null {
  if (!result || !sel) return REASONING_LEVELS
  const provider = result.providers.find(item => item.slug === sel.provider)
  const capabilities = provider?.capabilities?.[sel.model]
  if (capabilities?.reasoning === false) return null
  return capabilities?.can_disable_reasoning === false ? REASONING_LEVELS.filter(level => level !== 'none') : REASONING_LEVELS
}

export interface ModelsStore {
  result(): ModelOptionsResult | undefined
  choices(): ModelChoice[]
  defaultSelection(): ModelSelection | null
  load(): Promise<void>
}

export function createModelsStore(deps: { client: GatewayClientLike }): ModelsStore {
  const [result, setResult] = createSignal<ModelOptionsResult>()
  let loading: Promise<void> | null = null
  const load = () => {
    if (result()) return Promise.resolve()
    if (!loading) {
      loading = deps.client.request('model.options', {}).then(
        value => { setResult(value); loading = null },
        error => { loading = null; throw error },
      )
    }
    return loading
  }
  deps.client.onReady(() => { void load().catch(() => undefined) })

  return {
    result,
    choices: () => {
      const value = result()
      return value ? flattenModels(value) : []
    },
    defaultSelection: () => {
      const value = result()
      return value?.model && value.provider ? { model: value.model, provider: value.provider } : null
    },
    load,
  }
}
