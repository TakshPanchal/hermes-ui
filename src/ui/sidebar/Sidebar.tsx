import { createEffect, createSignal, For, onCleanup, onMount, Show, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { IS_MAC } from '../../lib/keys'
import type { Section } from '../../state/ui'
import { Avatar } from '../Avatar'
import { Icon, type IconName } from '../Icon'
import { Keyed } from '../Keyed'
import { ProfileRow } from './ProfileRow'
import { currentProfile, roster, setExpanded, sidebarOrder, visibleRows } from './roster'
import { deleteWithUndo } from './ThreadRow'

const ENTRIES: readonly { section: Section; label: string; icon: IconName }[] = [
  { section: 'skills', label: 'Skills', icon: 'skills' },
  { section: 'cron', label: 'Cron', icon: 'clock' },
  { section: 'kanban', label: 'Kanban', icon: 'board' },
  { section: 'memory', label: 'Memory', icon: 'memory' },
  { section: 'settings', label: 'Settings', icon: 'gear' },
]

export function Sidebar(): JSX.Element {
  const app = useApp()
  const [modHeld, setModHeld] = createSignal(false)
  createEffect(() => {
    const view = app.ui.view()
    if (view.kind === 'thread') app.sessions.clearUnreadAway(view.sessionId)
  })
  const entries = () => roster(app)
  const pinned = () => app.profiles.list().filter(profile => profile.pinned)
  const order = () => sidebarOrder(app)
  /** Opens the agent and its lists so a rename request finds the row on screen. */
  const onRenameRequest = (event: Event) => {
    const detail = (event as CustomEvent<{ sessionId: string; ready?: boolean }>).detail
    if (!detail || detail.ready) return
    const entry = entries().find(candidate => candidate.active.some(row => row.session_id === detail.sessionId) || candidate.archive.some(row => row.session_id === detail.sessionId))
    if (!entry) return
    event.stopImmediatePropagation()
    const name = entry.profile.name
    if (app.ui.sidebarCollapsed()) app.ui.toggleSidebar()
    setExpanded(app, name, true)
    const archived = entry.archive.some(row => row.session_id === detail.sessionId)
    if (archived && !app.ui.archiveOpen(name)) app.ui.toggleArchive(name)
    if (!archived && !visibleRows(app, entry).some(row => row.session_id === detail.sessionId) && !app.ui.showsAll(name)) app.ui.toggleShowAll(name)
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
  const deleteThread = (id: string) => deleteWithUndo(app, id)
  const openAgent = (name: string) => {
    setExpanded(app, name, true)
    const entry = entries().find(candidate => candidate.profile.name === name)
    const next = entry?.waiting[0] ?? entry?.active[0]
    if (next) app.ui.openThread(next.session_id, name)
    else app.ui.openNew(null, name)
  }

  const mod = IS_MAC ? '⌘' : 'Ctrl+'
  const topRow = 'group/top flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-surface'
  const loaded = () => app.profiles.hydrated() && app.sessions.hydrated()
  let aside: HTMLElement | undefined
  // An overlay sidebar takes focus when it opens; the page behind it is inert until it closes.
  createEffect(() => {
    if (app.ui.sidebarOverlay()) aside?.querySelector<HTMLElement>('button')?.focus()
  })

  return <>
  <Show when={!app.ui.sidebarCollapsed()}><div aria-hidden="true" class="fixed inset-0 z-20 bg-fg/30 md:hidden" onClick={() => app.ui.toggleSidebar()} /></Show>
  <aside ref={aside} aria-label="Agents and threads" data-hydrated={loaded() ? 'true' : 'false'} inert={app.ui.sidebarCollapsed()} onKeyDown={event => { if (event.key === 'Escape' && app.ui.sidebarOverlay()) app.ui.toggleSidebar() }} class={`flex shrink-0 flex-col overflow-hidden bg-sidebar transition-[width] duration-150 motion-reduce:transition-none max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-30 ${app.ui.sidebarCollapsed() ? 'w-0' : 'w-[300px] max-md:w-[min(300px,85vw)]'}`}>
    <div class="flex flex-col gap-0.5 px-2 pb-2 pt-2">
      <div class="flex items-center gap-1">
        <button class={`${topRow} min-w-0 flex-1`} onClick={() => app.ui.setPaletteOpen(true)}><Icon name="search" class="shrink-0" /><span class="flex-1">Search</span><kbd aria-hidden="true" class="text-[12px] text-fg-subtle opacity-0 group-hover/top:opacity-100">{mod}K</kbd></button>
        <button type="button" class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-surface hover:text-fg" aria-label="Hide sidebar" title={`Hide sidebar (${mod}B)`} onClick={() => app.ui.toggleSidebar()}><Icon name="sidebar" /></button>
      </div>
      <button class={topRow} onClick={() => {
        const view = app.ui.view()
        app.ui.openNew(view.kind === 'thread' ? app.threads.get(view.sessionId)?.cwd ?? null : null, currentProfile(app))
      }}><Icon name="pen" class="shrink-0" /><span class="flex-1">New thread</span><kbd aria-hidden="true" class="text-[12px] text-fg-subtle opacity-0 group-hover/top:opacity-100">{mod}N</kbd></button>
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
      <Show when={pinned().length > 0}>
        <ul aria-label="Pinned agents" class="mb-2 grid grid-cols-4 gap-1 px-1">
          <For each={pinned()}>{profile => <li>
            <button type="button" class="flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2 hover:bg-surface" onClick={() => openAgent(profile.name)}>
              <Avatar profile={profile} name={profile.name} size={48} />
              <span class="w-full truncate text-center text-[12px] text-fg-muted">{profile.title}</span>
            </button>
          </li>}</For>
        </ul>
      </Show>
      <h2 class="px-2.5 pb-1 pt-2 text-[13px] font-medium text-fg-muted">Agents</h2>
      <Show when={loaded()} fallback={<Show when={app.sessions.loadError()} fallback={<div role="status" class="px-2.5 py-2 text-[13px] text-fg-subtle">Loading agents…</div>}><div role="status" class="flex items-center gap-2 px-2.5 py-2 text-[13px] text-fg-subtle"><span>Couldn't load threads</span><button type="button" class="rounded-full bg-surface px-3 py-1 text-fg hover:bg-surface-2" onClick={() => void app.sessions.refresh().catch(() => undefined)}>Retry</button></div></Show>}>
        <div class="flex flex-col gap-0.5">
          <Keyed each={entries()} by={entry => entry.profile.name}>{entry => <ProfileRow entry={entry()} order={order()} showShortcut={modHeld()} onDelete={deleteThread} />}</Keyed>
        </div>
      </Show>
    </div>
    <nav aria-label="Agent tools" class="flex flex-col gap-0.5 border-t border-border px-2 py-2">
      <For each={ENTRIES}>{item => {
        const active = () => {
          const view = app.ui.view()
          return view.kind === 'section' && view.section === item.section
        }
        return <button type="button" aria-current={active() ? 'page' : undefined} class={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-fg-muted hover:bg-surface hover:text-fg ${active() ? 'bg-surface text-fg' : ''}`} onClick={() => app.ui.openSection(item.section, item.section === 'settings' ? null : currentProfile(app))}>
          <Icon name={item.icon} class="shrink-0" /><span>{item.label}</span>
        </button>
      }}</For>
    </nav>
  </aside>
  </>
}
