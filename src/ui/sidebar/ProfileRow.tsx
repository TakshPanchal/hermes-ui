import { Show, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { relativeTime } from '../../lib/time'
import { rowActivity } from '../../state/sessions'
import { Avatar } from '../Avatar'
import { Icon } from '../Icon'
import { isExpanded, ROW_LIMIT, setExpanded, visibleRows, type RosterEntry } from './roster'
import { ThreadList } from './ThreadList'

/** Indented past the thread rows' status-glyph slot so labels line up with thread titles. */
const quietButton = 'w-full rounded-lg py-1.5 pl-7 pr-2 text-left text-[13px] text-fg-subtle hover:bg-surface hover:text-fg'

/** One agent in the roster: who it is, what it last did, whether it waits on you; opens into its threads. */
export function ProfileRow(props: { entry: RosterEntry; order: string[]; showShortcut: boolean; onDelete: (id: string) => void }): JSX.Element {
  const app = useApp()
  const name = () => props.entry.profile.name
  const open = () => isExpanded(app, name())
  const hidden = () => props.entry.active.length - visibleRows(app, props.entry).length
  const working = () => props.entry.active.find(row => app.sessions.isRunning(row.session_id))
  const activity = () => {
    const running = working()
    if (running) return `Working on ${running.title.trim() || 'a thread'}`
    const count = props.entry.active.length
    // Open, the latest thread is listed right below; the line counts threads instead of repeating it.
    if (open() && count > 0) return `${count}${app.sessions.hasMore(name()) ? '+' : ''} ${count === 1 ? 'thread' : 'threads'}`
    const latest = props.entry.active[0] ?? props.entry.archive[0]
    if (!latest) return props.entry.profile.description ?? 'No threads yet'
    return latest.title.trim() || latest.preview?.trim() || 'Untitled thread'
  }
  const waitingSince = () => {
    const oldest = props.entry.waiting[0]
    return oldest ? relativeTime(rowActivity(oldest), app.sessions.now()) : null
  }
  const listId = () => `agent-threads-${name()}`

  return <section data-testid="profile-row" data-profile={name()} class="flex flex-col">
    <div class="group/agent relative">
      <button
        type="button"
        aria-expanded={open()}
        aria-controls={listId()}
        class="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-surface"
        onClick={() => setExpanded(app, name(), !open())}
      >
        <Avatar profile={props.entry.profile} name={name()} size={32} />
        <span class="min-w-0 flex-1 group-hover/agent:pr-7 group-focus-within/agent:pr-7">
          <span class="flex min-w-0 items-center gap-2">
            <span class="min-w-0 truncate font-medium">{props.entry.profile.title}</span>
            <Show when={waitingSince()}>{since => <span class="shrink-0 rounded-full bg-ink px-2 py-px text-[12px] font-medium tabular-nums text-bg">Needs you · {since()}</span>}</Show>
          </span>
          <span class="block truncate text-[13px] text-fg-muted">{activity()}</span>
        </span>
        <Icon name="chevron" class={`shrink-0 text-fg-subtle transition-transform duration-150 group-hover/agent:opacity-0 group-focus-within/agent:opacity-0 ${open() ? '' : '-rotate-90'}`} />
      </button>
      <button
        type="button"
        class="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-fg-muted opacity-0 hover:bg-surface-2 hover:text-fg focus:opacity-100 group-hover/agent:opacity-100 group-focus-within/agent:opacity-100"
        aria-label={`New thread with ${props.entry.profile.title}`}
        title={`New thread with ${props.entry.profile.title}`}
        onClick={() => {
          setExpanded(app, name(), true)
          app.ui.openNew(null, name())
        }}
      ><Icon name="pen" /></button>
    </div>
    <Show when={open()}>
      <div id={listId()} class="mb-1 pl-9">
        <Show when={props.entry.active.length > 0 || props.entry.archive.length > 0} fallback={<p class="py-1.5 pl-7 pr-2 text-[13px] text-fg-subtle">No threads yet</p>}>
          <ThreadList rows={visibleRows(app, props.entry)} order={props.order} showShortcut={props.showShortcut} onDelete={props.onDelete} />
          <Show when={hidden() > 0 || (app.ui.showsAll(name()) && props.entry.active.length > ROW_LIMIT)}>
            <button type="button" class={quietButton} onClick={() => app.ui.toggleShowAll(name())}>{hidden() > 0 ? `Show ${hidden()} more` : 'Show fewer'}</button>
          </Show>
          <Show when={props.entry.archive.length > 0}>
            <button type="button" aria-expanded={app.ui.archiveOpen(name())} class={`flex items-center gap-2 ${quietButton}`} onClick={() => app.ui.toggleArchive(name())}>
              <Icon name="archive" class="shrink-0" />
              <span class="flex-1">Archive</span>
              <span class="tabular-nums">{props.entry.archive.length}</span>
              <Icon name="chevron" class={`shrink-0 transition-transform duration-150 ${app.ui.archiveOpen(name()) ? '' : '-rotate-90'}`} />
            </button>
            <Show when={app.ui.archiveOpen(name())}>
              <div class="pl-3"><ThreadList rows={props.entry.archive} order={[]} showShortcut={false} onDelete={props.onDelete} /></div>
            </Show>
          </Show>
        </Show>
        <Show when={app.sessions.hasMore(name())}>
          <button type="button" class={quietButton} onClick={() => void app.sessions.loadMore(name())}>Load older threads</button>
        </Show>
      </div>
    </Show>
  </section>
}
