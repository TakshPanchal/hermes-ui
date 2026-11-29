import { createSignal } from 'solid-js'
import type { ClientStatus, GatewayClientLike } from '../gateway/client'
import type { Health } from '../../shared/health'

export type Screen = 'app' | 'connecting' | 'starting' | 'failed' | 'no-cli' | 'incompatible'

export function screenFor(health: Health | null, status: ClientStatus, everReady: boolean): Screen {
  if (status === 'incompatible') return 'incompatible'
  if (status === 'ready' || everReady) return 'app'
  if (health && health.state !== 'ready') return health.state
  return 'connecting'
}

export interface ConnectionStore {
  status(): ClientStatus
  health(): Health | null
  screen(): Screen
  dispose(): void
}

export function createConnectionStore(deps: {
  client: GatewayClientLike
  fetchHealth?: () => Promise<Health>
  pollMs?: number
}): ConnectionStore {
  const fetchHealth = deps.fetchHealth ?? (async () => {
    const response = await fetch('/api/health')
    if (!response.ok) throw new Error(`Health check failed: ${response.status}`)
    return response.json() as Promise<Health>
  })
  const pollMs = deps.pollMs ?? 2_000
  const [status, setStatus] = createSignal(deps.client.status)
  const [health, setHealth] = createSignal<Health | null>(null)
  let everReady = deps.client.status === 'ready'
  let disposed = false
  let inFlight = false
  let sequence = 0
  let timer: number | undefined
  const shouldPoll = () => health()?.state !== 'ready' || status() !== 'ready'
  const stopPolling = () => {
    if (timer !== undefined) {
      window.clearInterval(timer)
      timer = undefined
    }
  }
  const ensurePolling = () => {
    if (disposed) return
    if (!shouldPoll()) {
      stopPolling()
      return
    }
    if (timer === undefined) timer = window.setInterval(() => { poll() }, pollMs)
  }
  const poll = () => {
    if (disposed || inFlight) return
    inFlight = true
    const requestSequence = sequence
    let request: Promise<Health>
    try {
      request = fetchHealth()
    } catch (error) {
      request = Promise.reject(error)
    }
    void request.then(
      next => {
        if (!disposed && requestSequence === sequence) setHealth(next)
      },
      () => {
        if (!disposed && requestSequence === sequence) setHealth({ state: 'failed', detail: 'Unable to reach Hermes UI' })
      },
    ).finally(() => {
      inFlight = false
      if (disposed) return
      ensurePolling()
      if (requestSequence !== sequence && shouldPoll()) poll()
    })
  }
  const refreshPolling = () => {
    ensurePolling()
    if (shouldPoll()) poll()
  }
  const offStatus = deps.client.onStatus(next => {
    setStatus(next)
    sequence += 1
    if (next === 'ready') everReady = true
    refreshPolling()
  })
  refreshPolling()

  return {
    status,
    health,
    screen: () => screenFor(health(), status(), everReady),
    dispose: () => {
      disposed = true
      sequence += 1
      offStatus()
      stopPolling()
    },
  }
}
