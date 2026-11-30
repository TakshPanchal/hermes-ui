import { For, type JSX } from 'solid-js'
import { useApp } from '../../app-context'
import { IS_MAC } from '../../lib/keys'
import { relativeTime } from '../../lib/time'
import { rowActivity } from '../../state/sessions'
import { Avatar } from '../Avatar'
import { Icon } from '../Icon'
import { Keyed } from '../Keyed'
import { openAgent, roster, startThread, type RosterEntry } from './roster'
import { ENTRIES, isEntryActive, openEntry } from './tools'

const button = 'relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-surface hover:text-fg'

/** What the sidebar shrinks to on wide screens: its top actions, one face per agent (an ink ring on those waiting on you), and the tool pages. */
export function Rail(props: { collapsed: boolean }): JSX.Element {
  const app = useApp()
  const mod = IS_MAC ? '⌘' : 'Ctrl+'
  const viewed = () => {
    const view = app.ui.view()
    return view.kind === 'thread' ? app.threads.profileOf(view.sessionId) : view.profile
  }
  const label = (entry: RosterEntry) => {
    const oldest = entry.waiting[0]
    return oldest ? `${entry.profile.title}, needs you · ${relativeTime(rowActivity(oldest), app.sessions.now())}` : entry.profile.title
  }

  return <nav aria-label="Sidebar hidden" inert={!props.collapsed} class={`absolute inset-y-0 left-0 flex w-[52px] flex-col items-center bg-sidebar py-2 transition-opacity ease-out motion-reduce:transition-none motion-reduce:delay-0 max-md:hidden ${props.collapsed ? 'opacity-100 delay-[40ms] duration-150' : 'opacity-0 duration-[60ms]'}`}>
    <div class="flex flex-col items-center gap-0.5">
      <button type="button" class={button} aria-label="Show sidebar" title={`Show sidebar (${mod}B)`} onClick={() => app.ui.toggleSidebar()}><Icon name="sidebar" /></button>
      <button type="button" class={button} aria-label="Search" title={`Search (${mod}K)`} onClick={() => app.ui.setPaletteOpen(true)}><Icon name="search" /></button>
      <button type="button" class={button} aria-label="New thread" title={`New thread (${mod}N)`} onClick={() => startThread(app)}><Icon name="pen" /></button>
    </div>
    <ul aria-label="Agents" class="my-2 flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto py-1 [scrollbar-width:none]">
      <Keyed each={roster(app)} by={entry => entry.profile.name}>{entry => <li>
        <button
          type="button"
          class={`${button} ${viewed() === entry().profile.name ? 'bg-surface text-fg' : ''}`}
          aria-current={viewed() === entry().profile.name ? 'true' : undefined}
          aria-label={label(entry())}
          title={label(entry())}
          onClick={() => openAgent(app, entry().profile.name)}
        >
          <span class={`inline-flex rounded-full ${entry().waiting.length > 0 ? 'ring-2 ring-ink ring-offset-2 ring-offset-sidebar' : ''}`}>
            <Avatar profile={entry().profile} name={entry().profile.name} size={28} />
          </span>
        </button>
      </li>}</Keyed>
    </ul>
    <div class="flex w-full flex-col items-center gap-0.5 border-t border-border pt-2">
      <For each={ENTRIES}>{item =>
        <button
          type="button"
          class={`${button} ${isEntryActive(app, item.section) ? 'bg-surface text-fg' : ''}`}
          aria-current={isEntryActive(app, item.section) ? 'page' : undefined}
          aria-label={item.label}
          title={item.label}
          onClick={() => openEntry(app, item.section)}
        ><Icon name={item.icon} /></button>
      }</For>
    </div>
  </nav>
}
