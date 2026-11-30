import type { App } from '../../app-context'
import type { Profile } from '../../state/profiles'
import { rowActivity } from '../../state/sessions'
import type { SessionRow } from '../../state/types'

/** Active threads an agent lists before "Show all". */
export const ROW_LIMIT = 5

export interface RosterEntry {
  profile: Profile
  active: SessionRow[]
  archive: SessionRow[]
  /** Threads asking the user for an answer, oldest wait first. */
  waiting: SessionRow[]
  /** Newest thread activity in Unix seconds, 0 without threads. */
  lastActive: number
}

export type RosterApp = Pick<App, 'profiles' | 'sessions' | 'threads' | 'ui'>

/** A thread waits on the user when its open view says so, or the gateway reports a pending question for it. */
export function needsYou(app: Pick<App, 'sessions' | 'threads'>, sessionId: string): boolean {
  return app.threads.status(sessionId) === 'needs-you' || app.sessions.liveStatus(sessionId) === 'waiting'
}

/** Agents with their threads: agents waiting on the user first, then by latest activity; the default agent breaks ties. */
export function roster(app: RosterApp): RosterEntry[] {
  return app.profiles.list().map((profile, index) => {
    const { active, archive } = app.sessions.ofProfile(profile.name)
    const waiting = active.filter(row => needsYou(app, row.session_id)).sort((a, b) => rowActivity(a) - rowActivity(b))
    return { entry: { profile, active, archive, waiting, lastActive: active[0] ? rowActivity(active[0]) : 0 }, index }
  }).sort((a, b) =>
    Number(b.entry.waiting.length > 0) - Number(a.entry.waiting.length > 0)
    || b.entry.lastActive - a.entry.lastActive
    || a.index - b.index,
  ).map(({ entry }) => entry)
}

/** Agents list their threads until the user collapses them; at first only the default agent is open. */
export function isExpanded(app: RosterApp, name: string): boolean {
  const expanded = app.ui.expandedProfiles()
  return expanded === null ? name === app.profiles.defaultName() : expanded.has(name)
}

export function setExpanded(app: RosterApp, name: string, open: boolean): void {
  const current = app.ui.expandedProfiles() ?? new Set([app.profiles.defaultName()])
  if (current.has(name) === open) return
  const next = new Set(current)
  if (open) next.add(name)
  else next.delete(name)
  app.ui.setExpandedProfiles(next)
}

/** The active threads an open agent shows: the newest few, plus any waiting on the user or open in the view. */
export function visibleRows(app: RosterApp, entry: RosterEntry): SessionRow[] {
  if (app.ui.showsAll(entry.profile.name) || entry.active.length <= ROW_LIMIT) return entry.active
  const view = app.ui.view()
  const openId = view.kind === 'thread' ? view.sessionId : null
  return entry.active.filter((row, index) => index < ROW_LIMIT || row.session_id === openId || needsYou(app, row.session_id))
}

/** Thread ids in sidebar order, open agents only: what ⌘1–9 and ⌘⇧[ ] step through. */
export function sidebarOrder(app: RosterApp): string[] {
  return roster(app).flatMap(entry => isExpanded(app, entry.profile.name) ? visibleRows(app, entry).map(row => row.session_id) : [])
}

/** Every thread waiting on the user, in roster order: what ⌘J cycles through. */
export function waitingOrder(app: RosterApp): SessionRow[] {
  return roster(app).flatMap(entry => entry.waiting)
}

/** The profile new threads start in: the one in view, else the default. */
export function currentProfile(app: RosterApp): string {
  const view = app.ui.view()
  if (view.profile !== null) return view.profile
  if (view.kind === 'thread') return app.threads.profileOf(view.sessionId) ?? app.profiles.defaultName()
  return app.profiles.defaultName()
}

/** Opens an agent on its most pressing thread: the oldest waiting on you, else the newest; a fresh thread when it has none. */
export function openAgent(app: RosterApp, name: string): void {
  setExpanded(app, name, true)
  const entry = roster(app).find(candidate => candidate.profile.name === name)
  const next = entry?.waiting[0] ?? entry?.active[0]
  if (next) app.ui.openThread(next.session_id, name)
  else app.ui.openNew(null, name)
}

/** Starts a thread with the agent in view, in the folder of the thread in view. */
export function startThread(app: RosterApp): void {
  const view = app.ui.view()
  app.ui.openNew(view.kind === 'thread' ? app.threads.get(view.sessionId)?.cwd ?? null : null, currentProfile(app))
}
