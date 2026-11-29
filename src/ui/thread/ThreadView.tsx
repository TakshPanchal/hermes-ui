import { createEffect, Index, onCleanup, Show, untrack, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { displayPath } from '../../state/sessions'
import { Composer } from '../composer/Composer'
import { PromptCards } from '../prompts/PromptCards'
import { toasts } from '../toasts'
import { TurnView } from './TurnView'

export function ThreadView(props: { sessionId: string }): JSX.Element {
  const app = useApp()
  let scroller: HTMLDivElement | undefined
  let pinned = true
  const t = () => app.threads.get(props.sessionId)!
  const cwd = () => t().cwd ?? app.sessions.row(props.sessionId)?.cwd ?? null
  createEffect(() => {
    const id = props.sessionId
    pinned = true
    let cancelled = false
    const leave = () => {
      void (untrack(() => app.threads.leave(id)) as Promise<void> | undefined)?.catch(error => console.error(error))
    }
    void untrack(() => app.threads.open(id)).then(
      () => { if (cancelled) leave() },
      error => {
        if (cancelled) return
        toasts.error(error instanceof Error ? error.message : String(error))
        // Nothing to show (a deleted thread reopened from the address bar): fall back to a new thread.
        if (untrack(() => app.threads.get(id)) === undefined) app.ui.openNew(null)
      },
    )
    onCleanup(() => {
      cancelled = true
      leave()
      untrack(() => app.threads.markRead(id))
    })
  })
  createEffect(() => {
    const thread = app.threads.get(props.sessionId)
    if (!thread) return
    thread.turns.length
    thread.prompts.length
    const lastTurn = thread.turns.at(-1)
    if (lastTurn?.kind === 'assistant') {
      lastTurn.reasoning.length
      for (const part of lastTurn.parts) {
        if (part.kind === 'text') part.text.length
        else (part.tool.resultText ?? part.tool.summary ?? '').length
      }
    }
    queueMicrotask(() => { if (pinned && scroller?.isConnected) scroller.scrollTop = scroller.scrollHeight })
  })
  return <Show when={app.threads.get(props.sessionId)}>{thread => <div class="flex min-h-0 flex-1 flex-col">
    <header class="flex min-w-0 items-baseline gap-3 px-5 py-3">
      <h1 class="shrink-0 truncate text-[15px] font-semibold max-w-[60%]">{t().title ?? app.sessions.row(props.sessionId)?.title ?? 'Untitled thread'}</h1>
      <p class="min-w-0 truncate text-[13px] text-fg-subtle">{[cwd() && displayPath(cwd()!), t().model ?? app.sessions.row(props.sessionId)?.model].filter(Boolean).join(' · ')}</p>
    </header>
    <div ref={scroller} class="flex-1 overflow-y-auto" onScroll={event => { const node = event.currentTarget; pinned = node.scrollHeight - node.scrollTop - node.clientHeight < 24 }}>
      <div class="mx-auto flex max-w-[768px] flex-col gap-10 px-6 pb-40 pt-4">
        <Index each={t().turns}>{(turn, index) => {
          const key = () => `${props.sessionId}:${turn().id}`
          return <Show when={key()} keyed>{_key => <TurnView sessionId={props.sessionId} turn={turn()} previous={index === 0 ? undefined : t().turns[index - 1]} running={t().running} last={index === t().turns.length - 1} lastUser={index === t().turns.findLastIndex(candidate => candidate.kind === 'user')} />}</Show>
        }}</Index>
        <PromptCards thread={t()} />
      </div>
    </div>
    <Show when={props.sessionId} keyed>{sessionId => <Composer mode="existing" sessionId={sessionId} />}</Show>
  </div>}</Show>
}