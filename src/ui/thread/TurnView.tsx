import { For, Index, Show, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import type { AssistantPart, AssistantTurn, Turn, UserTurn } from '../../state/types'
import { toasts } from '../toasts'
import { Markdown } from './Markdown'
import { Reasoning } from './Reasoning'
import { ToolRow } from './ToolRow'

export function TurnView(props: { sessionId: string; turn: Turn; previous: Turn | undefined }): JSX.Element {
  const app = useApp()
  if (props.turn.kind === 'user') {
    const user = () => props.turn as UserTurn
    return <article class="ml-auto max-w-[85%] rounded-md bg-surface px-3 py-2 text-[15px] leading-relaxed">
      <div class="whitespace-pre-wrap">{user().text}</div>
      <Show when={user().images.length > 0}><div class="mt-2 flex flex-wrap gap-2"><For each={user().images}>{image => <Show when={image.previewUrl} fallback={<span class="inline-flex items-center gap-1 rounded-md border border-border bg-surface-2 px-2 py-1 text-xs text-fg-muted"><span aria-hidden="true">▣</span>{image.name}</span>}><img class="h-16 w-16 rounded object-cover" src={image.previewUrl} alt={image.name} /></Show>}</For></div></Show>
    </article>
  }
  const assistant = () => props.turn as AssistantTurn
  const previousUser = () => props.previous?.kind === 'user' ? props.previous : undefined
  return <article data-testid="assistant-message" class="text-[15px] leading-relaxed">
    <Show when={assistant().reasoning}><Reasoning text={assistant().reasoning} startedAt={assistant().reasoningStartedAt} endedAt={assistant().reasoningEndedAt} streaming={assistant().status === 'streaming'} /></Show>
    <Index each={assistant().parts}>{part => <Show when={part().kind === 'text'} fallback={<ToolRow tool={(part() as Extract<AssistantPart, { kind: 'tool' }>).tool} />}>
      <div data-testid="assistant-text"><Markdown source={(part() as Extract<AssistantPart, { kind: 'text' }>).text} streaming={assistant().status === 'streaming'} /></div>
    </Show>}</Index>
    <Show when={assistant().error}>{error => <div class="mt-2 text-danger">{error().message}<Show when={error().recoverable && previousUser()}><button class="ml-2 underline" onClick={() => {
      const user = previousUser()
      if (user) void app.threads.retry(props.sessionId, user.id).catch(reason => toasts.error(reason instanceof Error ? reason.message : String(reason)))
    }}>Retry</button></Show></div>}</Show>
  </article>
}
