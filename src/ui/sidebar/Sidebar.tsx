import { createEffect, createSignal, For, onCleanup, onMount, Show, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { visibleOrder } from '../../state/sessions'
import { ProjectGroup } from './ProjectGroup'
import { deleteWithUndo } from './ThreadRow'

export function Sidebar(): JSX.Element {
  const app = useApp()
  const [now, setNow] = createSignal(Date.now())
  createEffect(() => {
    const view = app.ui.view()
    if (view.kind === 'thread') app.sessions.clearUnreadAway(view.sessionId)
  })
  const onRenameRequest = (event: Event) => {
    const detail = (event as CustomEvent<{ sessionId: string; ready?: boolean }>).detail
    if (!detail || detail.ready) return
    const group = app.sessions.groups().find(candidate => candidate.rows.some(row => row.session_id === detail.sessionId))
    if (!group) return
    event.stopImmediatePropagation()
    if (app.ui.sidebarCollapsed()) app.ui.toggleSidebar()
    if (app.ui.collapsedGroups().has(group.key)) app.ui.toggleGroup(group.key)
    queueMicrotask(() => window.dispatchEvent(new CustomEvent('hermes-ui:rename', { detail: { ...detail, ready: true } })))
  }
  onMount(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    window.addEventListener('hermes-ui:rename', onRenameRequest, true)
    onCleanup(() => {
      window.clearInterval(timer)
      window.removeEventListener('hermes-ui:rename', onRenameRequest, true)
    })
  })
  const order = () => visibleOrder(app.sessions.groups(), app.ui.collapsedGroups())
  const deleteThread = (id: string) => deleteWithUndo(app, id)

  return <aside data-hydrated={app.sessions.hydrated() ? 'true' : 'false'} inert={app.ui.sidebarCollapsed()} class={`flex shrink-0 flex-col overflow-hidden border-r border-border bg-surface transition-[width] duration-150 ${app.ui.sidebarCollapsed() ? 'w-0 border-r-0' : 'w-[260px]'}`}>
    <div class="flex gap-2 p-2">
      <button class="min-w-0 flex-1 rounded-md border border-border px-2 py-1 text-left text-fg-muted" onClick={() => app.ui.setPaletteOpen(true)}>Search threads…</button>
      <button class="rounded-md border border-border px-2 py-1" onClick={() => {
        const view = app.ui.view()
        app.ui.openNew(view.kind === 'thread' ? app.threads.get(view.sessionId)?.cwd ?? null : null)
      }}>New</button>
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto" onScroll={event => {
      const element = event.currentTarget
      if (element.scrollHeight - element.scrollTop - element.clientHeight < 16 && app.sessions.hasMore()) void app.sessions.loadMore()
    }}>
      <Show when={app.sessions.hydrated()} fallback={<Show when={app.sessions.loadError()} fallback={<div role="status" class="px-3 py-4 text-xs text-fg-subtle">Loading threads…</div>}><div role="status" class="flex items-center gap-2 px-3 py-4 text-xs text-fg-subtle"><span>Couldn't load threads</span><button type="button" class="rounded border border-border px-2 py-0.5 text-fg" onClick={() => void app.sessions.refresh().catch(() => undefined)}>Retry</button></div></Show>}>
        <For each={app.sessions.groups()}>{group => <ProjectGroup group={group} order={order()} now={now()} onDelete={deleteThread} />}</For>
      </Show>
    </div>
  </aside>
}
