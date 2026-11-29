import { createEffect, createSignal, For, onCleanup, onMount, Show, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { IS_MAC } from '../../lib/keys'
import { visibleOrder } from '../../state/sessions'
import { Icon } from '../Icon'
import { ProjectGroup } from './ProjectGroup'
import { ThreadList } from './ThreadList'
import { deleteWithUndo } from './ThreadRow'

export function Sidebar(): JSX.Element {
  const app = useApp()
  const [modHeld, setModHeld] = createSignal(false)
  createEffect(() => {
    const view = app.ui.view()
    if (view.kind === 'thread') app.sessions.clearUnreadAway(view.sessionId)
  })
  const onRenameRequest = (event: Event) => {
    const detail = (event as CustomEvent<{ sessionId: string; ready?: boolean }>).detail
    if (!detail || detail.ready) return
    const group = app.sessions.groups().find(candidate => candidate.rows.some(row => row.session_id === detail.sessionId))
    const archived = app.sessions.archive().some(row => row.session_id === detail.sessionId)
    if (!group && !archived) return
    event.stopImmediatePropagation()
    if (app.ui.sidebarCollapsed()) app.ui.toggleSidebar()
    if (group && app.ui.collapsedGroups().has(group.key)) app.ui.toggleGroup(group.key)
    if (archived && !app.ui.archiveOpen()) app.ui.toggleArchive()
    queueMicrotask(() => window.dispatchEvent(new CustomEvent('hermes-ui:rename', { detail: { ...detail, ready: true } })))
  }
  const onModifier = (event: KeyboardEvent) => setModHeld(IS_MAC ? event.metaKey : event.ctrlKey)
  const releaseModifier = () => setModHeld(false)
  onMount(() => {
    window.addEventListener('hermes-ui:rename', onRenameRequest, true)
    window.addEventListener('keydown', onModifier)
    window.addEventListener('keyup', onModifier)
    window.addEventListener('blur', releaseModifier)
    onCleanup(() => {
      window.removeEventListener('hermes-ui:rename', onRenameRequest, true)
      window.removeEventListener('keydown', onModifier)
      window.removeEventListener('keyup', onModifier)
      window.removeEventListener('blur', releaseModifier)
    })
  })
  const order = () => visibleOrder(app.sessions.groups(), app.ui.collapsedGroups())
  const deleteThread = (id: string) => deleteWithUndo(app, id)

  const mod = IS_MAC ? '⌘' : 'Ctrl+'
  const topRow = 'group/top flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-surface'

  return <aside data-hydrated={app.sessions.hydrated() ? 'true' : 'false'} inert={app.ui.sidebarCollapsed()} class={`flex shrink-0 flex-col overflow-hidden bg-sidebar transition-[width] duration-150 ${app.ui.sidebarCollapsed() ? 'w-0' : 'w-[260px]'}`}>
    <div class="flex flex-col gap-0.5 px-2 pb-3 pt-2">
      <button class={topRow} onClick={() => {
        const view = app.ui.view()
        app.ui.openNew(view.kind === 'thread' ? app.threads.get(view.sessionId)?.cwd ?? null : null)
      }}><Icon name="pen" class="shrink-0" /><span class="flex-1">New thread</span><kbd aria-hidden="true" class="text-[12px] text-fg-subtle opacity-0 group-hover/top:opacity-100">{mod}N</kbd></button>
      <button class={topRow} onClick={() => app.ui.setPaletteOpen(true)}><Icon name="search" class="shrink-0" /><span class="flex-1">Search threads</span><kbd aria-hidden="true" class="text-[12px] text-fg-subtle opacity-0 group-hover/top:opacity-100">{mod}K</kbd></button>
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto" onScroll={event => {
      const element = event.currentTarget
      if (element.scrollHeight - element.scrollTop - element.clientHeight < 16 && app.sessions.hasMore()) void app.sessions.loadMore()
    }}>
      <Show when={app.sessions.hydrated()} fallback={<Show when={app.sessions.loadError()} fallback={<div role="status" class="px-4 py-4 text-[13px] text-fg-subtle">Loading threads…</div>}><div role="status" class="flex items-center gap-2 px-4 py-4 text-[13px] text-fg-subtle"><span>Couldn't load threads</span><button type="button" class="rounded-full bg-surface px-3 py-1 text-fg hover:bg-surface-2" onClick={() => void app.sessions.refresh().catch(() => undefined)}>Retry</button></div></Show>}>
        <For each={app.sessions.groups()}>{group => <ProjectGroup group={group} order={order()} showShortcut={modHeld()} onDelete={deleteThread} />}</For>
        <Show when={app.sessions.archive().length > 0}>
          <section class="mx-2 mb-2 border-t border-border pt-2">
            <button aria-expanded={app.ui.archiveOpen()} class="group/head flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-fg-muted hover:bg-surface hover:text-fg" onClick={() => app.ui.toggleArchive()}>
              <Icon name="archive" class="shrink-0" />
              <span class="min-w-0 flex-1 truncate">Archive</span>
              <span class="text-[12px] tabular-nums text-fg-subtle">{app.sessions.archive().length}</span>
              <Icon name="chevron" class={`shrink-0 text-fg-subtle transition-transform duration-150 ${app.ui.archiveOpen() ? '' : '-rotate-90'}`} />
            </button>
            <Show when={app.ui.archiveOpen()}>
              <div class="pl-4">
                <ThreadList rows={app.sessions.archive()} order={[]} showShortcut={false} onDelete={deleteThread} />
                <Show when={app.sessions.hasMore()}>
                  <button type="button" class="mt-1 w-full rounded-lg px-2 py-1.5 text-left text-[13px] text-fg-subtle hover:bg-surface hover:text-fg" onClick={() => void app.sessions.loadMore()}>Load older threads</button>
                </Show>
              </div>
            </Show>
          </section>
        </Show>
      </Show>
    </div>
  </aside>
}
