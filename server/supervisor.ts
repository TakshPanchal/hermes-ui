import type { Health } from '../shared/health'
import type { EnsureOutcome, GatewayStarter } from './gateway'
import { TicketError, type BrokerEvent, type TicketBroker } from './tickets'

export interface Supervisor {
  start(): void
  stop(): void
  health(): Health
  mint(): Promise<{ ticket: string; apiOrigin: string }>
}

export interface SupervisorDeps {
  starter: GatewayStarter
  broker: TicketBroker
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  log?: (line: string) => void
}

export function nextDelay(prev: number | null, min: number, max: number): number {
  return prev === null ? min : Math.min(prev * 2, max)
}

export function createSupervisor(deps: SupervisorDeps): Supervisor {
  const sleep = deps.sleep ?? ((ms, signal) => {
    const { promise, resolve } = Promise.withResolvers<void>()
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    }, { once: true })
    return promise
  })
  let current: Health = { state: 'starting' }
  let started = false
  let stopped = false
  let ensureDelay: number | null = null
  let ticketDelay: number | null = null
  let sleepController: AbortController | null = null
  let settleBrokerWaiter: (() => void) | null = null

  const wait = async (ms: number): Promise<void> => {
    const controller = new AbortController()
    sleepController = controller
    try {
      await sleep(ms, controller.signal)
    } finally {
      if (sleepController === controller) sleepController = null
    }
  }

  const awaitBroker = () => {
    const { promise, resolve } = Promise.withResolvers<'lost' | 'incompatible'>()
    let settled = false
    const remove = deps.broker.onEvent((event: BrokerEvent) => {
      if (event.type === 'ready') {
        current = { state: 'ready' }
        return
      }
      if (settled) return
      settled = true
      remove()
      settleBrokerWaiter = null
      if (event.type === 'incompatible') {
        current = event.health
        resolve('incompatible')
        return
      }
      current = { state: 'starting', detail: 'Reconnecting to Hermes' }
      resolve('lost')
    })
    settleBrokerWaiter = () => {
      if (settled) return
      settled = true
      remove()
      settleBrokerWaiter = null
      resolve('lost')
    }
    deps.broker.start()
    return promise
  }

  const run = async () => {
    while (!stopped) {
      const outcome: EnsureOutcome = await deps.starter.ensure()
      if (stopped) return
      if (outcome.kind === 'fatal') {
        current = outcome.health
        return
      }
      if (outcome.kind === 'retry') {
        current = outcome.health
        ensureDelay = nextDelay(ensureDelay, 2000, 30000)
        await wait(ensureDelay)
        continue
      }
      ensureDelay = null
      const result = await awaitBroker()
      if (stopped || result === 'incompatible') return
      ticketDelay = nextDelay(ticketDelay, 500, 5000)
      await wait(ticketDelay)
    }
  }

  return {
    start() {
      if (!started) {
        started = true
        void run()
      }
    },
    stop() {
      stopped = true
      sleepController?.abort()
      settleBrokerWaiter?.()
      deps.broker.stop()
    },
    health() {
      return current
    },
    async mint() {
      if (current.state !== 'ready') throw new TicketError('not_ready')
      const result = await deps.broker.mint()
      ticketDelay = null
      return result
    },
  }
}
