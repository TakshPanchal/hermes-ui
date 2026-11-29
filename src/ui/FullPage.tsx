import { Show, type JSX } from 'solid-js'
import type { Health } from '../../shared/health'
import type { ClientStatus } from '../gateway/client'
import type { Screen } from '../state/connection'

type NonAppScreen = Exclude<Screen, 'app'>

interface ScreenMessage {
  title: string
  details: string[]
}

export function screenMessage(screen: NonAppScreen, health: Health | null): ScreenMessage {
  const detail = health?.detail ?? 'Unknown error'
  const versions = `Found protocol ${health?.found?.protocol ?? 'unknown'} / runtime ${health?.found?.runtimeProtocol ?? 'unknown'}; expected protocol ${health?.expected?.protocol ?? 1} / runtime ${health?.expected?.runtimeProtocol ?? 1}.`
  switch (screen) {
    case 'connecting':
      return { title: 'Connecting to Hermes…', details: [] }
    case 'starting':
      return { title: 'Starting Hermes…', details: health?.detail ? [health.detail] : [] }
    case 'failed':
      return { title: `Hermes couldn't start: ${detail}`, details: ['Run `hermes gateway ensure` in a terminal to see the same result.'] }
    case 'no-cli':
      return { title: "Can't find the `hermes` command. Set `HERMES_BIN` and restart Hermes UI.", details: [] }
    case 'incompatible':
      return {
        title: 'This Hermes version speaks a different gateway protocol.',
        details: [
          versions,
          `Capabilities found: ${(health?.found?.capabilities ?? []).join(', ') || 'none'}; expected: ${(health?.expected?.capabilities ?? []).join(', ') || 'none'}.`,
        ],
      }
  }
}

export function reconnectMessage(health: Health | null): string {
  if (!health || health.state === 'ready') return 'Reconnecting…'
  const message = screenMessage(health.state, health)
  return health.state === 'starting' && message.details[0] ? `${message.title} ${message.details[0]}` : message.title
}

export function ReconnectBar(props: { status: ClientStatus; health: Health | null }): JSX.Element {
  return <Show when={props.status !== 'ready'}><div class="absolute inset-x-0 top-2 z-10 flex justify-center"><div class="rounded-full bg-surface px-4 py-1.5 text-[13px] text-fg-muted shadow-lg">{reconnectMessage(props.health)}</div></div></Show>
}

export function FullPage(props: { screen: NonAppScreen; health: Health | null }): JSX.Element {
  const message = () => screenMessage(props.screen, props.health)
  return <main class="flex h-full items-center justify-center bg-bg px-6 text-fg"><div class="max-w-md space-y-3 text-center"><p class="text-[20px] font-medium">{message().title}</p>{message().details.map(detail => <p class="text-fg-muted">{detail}</p>)}</div></main>
}
