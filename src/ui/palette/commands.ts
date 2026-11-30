import type { App } from '../../app-context'
import { currentProfile } from '../sidebar/roster'
import { setThreadArchived } from '../sidebar/archive'
import { deleteWithUndo } from '../sidebar/ThreadRow'
import { cwdForNewThread } from '../../lib/new-thread-cwd'
import { displayPath } from '../../state/sessions'
import { branchThread } from '../thread-actions'

export interface PaletteCommand {
  id: string
  label: string
  detail?: string
  hint?: string
  disabled?: string
  run: () => void
}

function rename(app: App, sessionId: string): void {
  app.ui.openThread(sessionId, app.threads.profileOf(sessionId) ?? null)
  queueMicrotask(() => window.dispatchEvent(new CustomEvent('hermes-ui:rename', { detail: { sessionId } })))
}

function focusModel(): void {
  queueMicrotask(() => window.dispatchEvent(new CustomEvent('hermes-ui:focus-model')))
}

export function buildCommands(app: App): PaletteCommand[] {
  const view = app.ui.view()
  const activeId = view.kind === 'thread' ? view.sessionId : null
  const active = activeId ? app.threads.get(activeId) : undefined
  const cwd = cwdForNewThread(view, app.threads)
  const commands: PaletteCommand[] = [
    { id: 'new-thread', label: 'New thread', hint: '⌘N', run: () => app.ui.openNew(cwd, currentProfile(app)) },
    { id: 'switch-model', label: 'Switch model…', run: focusModel },
  ]
  if (activeId) {
    commands.push({ id: 'rename-thread', label: 'Rename thread', run: () => rename(app, activeId) })
    const running = active?.running || app.sessions.isRunning(activeId)
    const archived = app.sessions.isArchived(activeId)
    commands.push({ id: 'branch-thread', label: 'Branch thread', detail: 'Copy into a new thread', disabled: running ? 'Stop the turn first' : undefined, run: () => void branchThread(app, activeId) })
    commands.push(archived
      ? { id: 'unarchive-thread', label: 'Unarchive thread', run: () => setThreadArchived(app, activeId, false) }
      : { id: 'archive-thread', label: 'Archive thread', disabled: running ? 'Stop the turn first' : undefined, run: () => setThreadArchived(app, activeId, true) })
    commands.push({ id: 'delete-thread', label: 'Delete thread', disabled: running ? 'Stop the turn first' : undefined, run: () => deleteWithUndo(app, activeId) })
  }
  for (const theme of ['system', 'light', 'dark'] as const) {
    commands.push({ id: `theme:${theme}`, label: `Theme: ${theme[0]!.toUpperCase()}${theme.slice(1)}`, run: () => app.ui.setTheme(theme) })
  }
  for (const profile of app.profiles.list()) {
    commands.push({ id: `new-thread:${profile.name}`, label: `New thread with ${profile.title}`, detail: profile.model ?? undefined, run: () => app.ui.openNew(null, profile.name) })
  }
  const projectPaths = new Set<string>()
  for (const group of app.sessions.groups()) {
    const newest = group.rows[0]
    const path = group.cwd ?? group.key
    if (!newest || projectPaths.has(path)) continue
    projectPaths.add(path)
    commands.push({ id: `jump:${group.key}`, label: `Jump to project: ${group.label}`, detail: group.cwd ? displayPath(group.cwd) : undefined, run: () => app.ui.openThread(newest.session_id, newest.profile ?? null) })
  }
  commands.push({ id: 'toggle-sidebar', label: 'Toggle sidebar', hint: '⌘B', run: () => app.ui.toggleSidebar() })
  return commands
}

export function filterCommands(cmds: PaletteCommand[], query: string): PaletteCommand[] {
  const needle = query.toLocaleLowerCase()
  return cmds.filter(command => {
    let cursor = 0
    for (const char of command.label.toLocaleLowerCase()) if (char === needle[cursor]) cursor += 1
    return cursor === needle.length
  })
}