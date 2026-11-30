import { createEffect, Index, onCleanup, Show, untrack, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { displayPath } from '../../state/sessions'
import { Avatar } from '../Avatar'
import { Composer } from '../composer/Composer'
import { Icon } from '../Icon'
import { PromptCards } from '../prompts/PromptCards'
import { toasts } from '../toasts'
import { ThreadPanel } from './ThreadPanel'
import { ThreadTitle } from './ThreadTitle'
import { TurnView } from './TurnView'

export function ThreadView(props: { sessionId: string }): JSX.Element {
  const app = useApp()
  let scroller: HTMLDivElement | undefined
  let pinned = true
  const t = () => app.threads.get(props.sessionId)!
  const cwd = () => t().cwd ?? app.sessions.row(props.sessionId)?.cwd ?? null
  const profileName = () => app.threads.profileOf(props.sessionId) ?? app.profiles.defaultName()
  const profile = () => app.profiles.get(profileName())
  const panel = () => app.ui.panel(props.sessionId)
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
  // A thread that vanishes after it loaded was deleted elsewhere: close it instead of leaving a blank pane on a dead route.
  createEffect<{ id: string; profile: string | null } | undefined>(loaded => {
    const id = props.sessionId
    if (app.threads.get(id) !== undefined) return { id, profile: untrack(() => app.threads.profileOf(id)) ?? null }
    if (loaded?.id === id) app.ui.openNew(null, loaded.profile)
    return undefined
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
  return <Show when={app.threads.get(props.sessionId)} fallback={<div role="status" class="min-w-0 flex-1">
    <span class="sr-only">Loading conversation…</span>
    <div aria-hidden="true" class="mx-auto flex max-w-[768px] flex-col gap-10 px-6 pt-16">
      <div class="ml-auto h-12 w-2/5 rounded-3xl bg-surface-2 motion-safe:animate-pulse" />
      <div class="flex flex-col gap-3">
        <div class="h-4 w-11/12 rounded-md bg-surface-2 motion-safe:animate-pulse" />
        <div class="h-4 w-4/5 rounded-md bg-surface-2 motion-safe:animate-pulse" />
        <div class="h-4 w-3/5 rounded-md bg-surface-2 motion-safe:animate-pulse" />
      </div>
      <div class="ml-auto h-12 w-1/3 rounded-3xl bg-surface-2 motion-safe:animate-pulse" />
    </div>
  </div>}>{thread => <div class="flex min-h-0 flex-1">
    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      <header class="flex min-w-0 items-center gap-3 px-5 py-3 max-md:group-data-[sidebar=collapsed]/main:pl-14">
        <span class="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-surface py-0.5 pl-0.5 pr-2.5 text-[13px] font-medium">
          <Avatar profile={profile()} name={profileName()} size={22} />
          {profile()?.title ?? profileName()}
        </span>
        {/* Keyed: switching threads without a blur (⌘1–9, ⌘⇧[ ]) must drop a half-typed title, never apply it to the next thread. */}
        <Show when={props.sessionId} keyed>{sessionId => <ThreadTitle
          title={app.threads.get(sessionId)?.title ?? app.sessions.row(sessionId)?.title ?? null}
          onRename={title => void app.threads.rename(sessionId, title).catch((error: unknown) => toasts.error(error instanceof Error ? error.message : 'Could not rename thread'))}
        />}</Show>
        <p class="min-w-0 flex-1 truncate text-[13px] text-fg-subtle max-md:hidden">{[cwd() && displayPath(cwd()!), t().model ?? app.sessions.row(props.sessionId)?.model].filter(Boolean).join(' · ')}</p>
        <span class="flex-1 md:hidden" />
        <button
          type="button"
          class={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-surface hover:text-fg ${panel() ? 'bg-surface text-fg' : 'text-fg-muted'}`}
          aria-pressed={panel() !== null}
          aria-label="Artifacts and subagents"
          title="Artifacts and subagents"
          onClick={() => app.ui.setPanel(props.sessionId, panel() ? null : 'artifacts')}
        ><Icon name="panel" /></button>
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
    </div>
    <Show when={panel()}>{tab => <aside aria-label="Artifacts and subagents" class="w-[360px] shrink-0 border-l border-border max-lg:w-[300px] max-md:fixed max-md:inset-0 max-md:z-30 max-md:w-auto max-md:border-l-0">
      <ThreadPanel sessionId={props.sessionId} profile={profileName()} tab={tab()} onTab={next => app.ui.setPanel(props.sessionId, next)} onClose={() => app.ui.setPanel(props.sessionId, null)} />
    </aside>}</Show>
  </div>}</Show>
}