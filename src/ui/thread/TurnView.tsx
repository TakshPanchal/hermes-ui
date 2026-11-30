import { createSignal, For, Index, onCleanup, onMount, Show, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import type { AssistantPart, AssistantTurn, Turn, UserTurn } from '../../state/types'
import { Icon } from '../Icon'
import { toasts } from '../toasts'
import { branchThread, rewindThread } from '../thread-actions'
import { Markdown } from './Markdown'
import { Reasoning } from './Reasoning'
import { ToolRow } from './ToolRow'

const ACTION = 'inline-flex h-8 w-8 items-center justify-center rounded-lg text-fg-muted hover:bg-surface hover:text-fg'

export function TurnView(props: { sessionId: string; turn: Turn; previous: Turn | undefined; running: boolean; last: boolean; lastUser?: boolean }): JSX.Element {
  const app = useApp()
  if (props.turn.kind === 'user') {
    const user = () => props.turn as UserTurn
    const [confirming, setConfirming] = createSignal(false)
    const [busy, setBusy] = createSignal(false)
    const act = (action: () => Promise<void>) => {
      if (busy()) return
      setBusy(true)
      void action().finally(() => { setBusy(false); setConfirming(false) })
    }
    const onRewindRequest = (event: Event) => {
      if (props.lastUser && (event as CustomEvent<{ sessionId: string }>).detail?.sessionId === props.sessionId) setConfirming(true)
    }
    onMount(() => window.addEventListener('hermes-ui:rewind', onRewindRequest))
    onCleanup(() => window.removeEventListener('hermes-ui:rewind', onRewindRequest))
    return <div data-testid="user-message" class="group/user ml-auto flex max-w-[70%] flex-col items-end">
      <article class="rounded-3xl bg-surface px-5 py-2.5 text-[16px] leading-relaxed">
        <div class="whitespace-pre-wrap break-words">{user().text}</div>
        <Show when={user().images.length > 0}><div class="mt-2 flex flex-wrap gap-2"><For each={user().images}>{image => <Show when={image.previewUrl} fallback={<span class="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-xs text-fg-muted"><span aria-hidden="true">▣</span>{image.name}</span>}><img class="h-20 w-20 rounded-xl object-cover" src={image.previewUrl} alt={image.name} /></Show>}</For></div></Show>
      </article>
      <Show when={!props.running}>
        <Show when={confirming()} fallback={<div class="mt-1 flex select-none gap-0.5 opacity-0 transition-opacity duration-150 group-hover/user:opacity-100 focus-within:opacity-100">
          <button type="button" class={ACTION} aria-label="Edit and resend" title="Rewind to this message to edit and resend it" onClick={() => setConfirming(true)}><Icon name="pen" /></button>
          <button type="button" class={ACTION} aria-label="Fork from here" title="Re-ask this message in a new thread; this thread stays as it is" disabled={busy()} onClick={() => act(() => branchThread(app, props.sessionId, { userTurnId: user().id }))}><Icon name="branch" /></button>
        </div>}>
          <div role="group" aria-label="Confirm rewind" class="mt-2 flex select-none flex-wrap items-center justify-end gap-2 text-[14px] text-fg-muted">
            <span>Rewinding removes this message and everything after it.</span>
            <button type="button" class="rounded-full bg-ink px-3 py-1 text-bg disabled:opacity-40" disabled={busy()} onClick={() => act(() => rewindThread(app, props.sessionId, user().id))}>Rewind</button>
            <button type="button" class="rounded-full bg-surface px-3 py-1 text-fg hover:bg-surface-2" disabled={busy()} onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </Show>
      </Show>
    </div>
  }
  const assistant = () => props.turn as AssistantTurn
  const previousUser = () => props.previous?.kind === 'user' ? props.previous : undefined
  const replyText = () => assistant().parts.flatMap(part => part.kind === 'text' && part.text.trim() ? [part.text] : []).join('\n\n')
  const [copied, setCopied] = createSignal(false)
  let copiedTimer: number | undefined
  onCleanup(() => window.clearTimeout(copiedTimer))
  const copy = () => {
    void navigator.clipboard.writeText(replyText()).then(() => {
      setCopied(true)
      window.clearTimeout(copiedTimer)
      copiedTimer = window.setTimeout(() => setCopied(false), 1500)
    }, () => toasts.error('Could not copy to the clipboard'))
  }
  const retry = () => {
    const user = previousUser()
    if (user) void app.threads.retry(props.sessionId, user.id).catch(reason => toasts.error(reason instanceof Error ? reason.message : String(reason)))
  }
  const finished = () => assistant().status === 'complete' || assistant().status === 'interrupted'
  return <article data-testid="assistant-message" class="group/reply text-[16px] leading-relaxed">
    <Show when={assistant().reasoning}><Reasoning text={assistant().reasoning} startedAt={assistant().reasoningStartedAt} endedAt={assistant().reasoningEndedAt} streaming={assistant().status === 'streaming'} /></Show>
    <div class="flex flex-col gap-1">
      <Index each={assistant().parts}>{part => <Show when={part().kind === 'text'} fallback={<ToolRow tool={(part() as Extract<AssistantPart, { kind: 'tool' }>).tool} />}>
        <div data-testid="assistant-text"><Markdown source={(part() as Extract<AssistantPart, { kind: 'text' }>).text} streaming={assistant().status === 'streaming'} /></div>
      </Show>}</Index>
    </div>
    <Show when={assistant().error}>{error => <div class="mt-3 flex items-center gap-3 text-[14px] text-danger">{error().message}<Show when={error().recoverable && previousUser()}><button class="rounded-full bg-surface px-3 py-1 text-fg hover:bg-surface-2" onClick={retry}>Retry</button></Show></div>}</Show>
    <Show when={finished() && replyText()}>
      <div class={`mt-1 -ml-1.5 flex select-none gap-0.5 transition-opacity duration-150 ${props.last ? '' : 'opacity-0 group-hover/reply:opacity-100 focus-within:opacity-100'}`}>
        <button type="button" class={ACTION} aria-label={copied() ? 'Copied' : 'Copy reply'} title="Copy" onClick={copy}><Icon name={copied() ? 'check' : 'copy'} /></button>
        <Show when={!props.running && previousUser()}><button type="button" class={ACTION} aria-label="Retry" title="Send the previous message again" onClick={retry}><Icon name="retry" /></button></Show>
      </div>
    </Show>
  </article>
}