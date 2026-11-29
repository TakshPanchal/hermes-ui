import type { SessionRow } from './types'

export interface ProjectGroup {
  key: string
  cwd: string | null
  label: string
  rows: SessionRow[]
  newest: number
}

export function rowActivity(row: SessionRow): number {
  return row.last_active_at ?? row.started_at ?? 0
}

/** Threads idle this long leave their project for the sidebar's Archive section. */
export const ARCHIVE_AFTER_MS = 7 * 24 * 60 * 60 * 1000

/**
 * Splits rows, keeping their order, into the project list and the Archive: archived threads, and
 * threads idle past ARCHIVE_AFTER_MS that are not running. A row without timestamps stays active.
 */
export function splitArchive(rows: SessionRow[], archived: { has(sessionId: string): boolean }, nowMs: number): { active: SessionRow[]; archive: SessionRow[] } {
  const active: SessionRow[] = []
  const archive: SessionRow[] = []
  for (const row of rows) {
    const activity = rowActivity(row)
    const idle = !row.running && activity > 0 && nowMs - activity * 1000 > ARCHIVE_AFTER_MS
    if (archived.has(row.session_id) || idle) archive.push(row)
    else active.push(row)
  }
  return { active, archive }
}

export function mergeFeeds(stored: SessionRow[], live: SessionRow[]): SessionRow[] {
  const byId = new Map(stored.map(row => [row.session_id, row]))
  for (const liveRow of live) {
    const storedRow = byId.get(liveRow.session_id)
    if (!storedRow) {
      byId.set(liveRow.session_id, liveRow)
      continue
    }
    const merged = { ...liveRow, ...storedRow, running: liveRow.running }
    for (const key of Object.keys(merged) as (keyof SessionRow)[]) {
      if (storedRow[key] == null && liveRow[key] != null) merged[key] = liveRow[key] as never
    }
    byId.set(liveRow.session_id, merged)
  }
  return [...byId.values()].sort((a, b) => rowActivity(b) - rowActivity(a))
}

const HOME_DIR = /^\/(?:Users|home)\/[^/]+$|^\/root$/

/** Collapses macOS `/private` aliases and trailing slashes so one folder forms one project. */
export function normalizeCwd(cwd: string): string {
  const trimmed = cwd.length > 1 ? cwd.replace(/\/+$/, '') : cwd
  return trimmed.replace(/^\/private(?=\/(?:tmp|var|etc)(?:\/|$))/, '')
}

export function displayPath(cwd: string): string {
  return cwd.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~')
}

/** Names each project by its folder, adding parent folders only where two projects would share a name. */
export function projectLabels(cwds: readonly string[]): Map<string, string> {
  const segments = new Map(cwds.filter(cwd => !HOME_DIR.test(cwd)).map(cwd => [cwd, cwd.split('/').filter(Boolean)]))
  const suffix = (parts: string[], depth: number) => parts.slice(-depth).join('/')
  const labels = new Map<string, string>()
  for (const cwd of cwds) {
    const parts = segments.get(cwd)
    if (!parts) { labels.set(cwd, 'Home'); continue }
    if (parts.length === 0) { labels.set(cwd, '/'); continue }
    let depth = 1
    while (depth < parts.length && [...segments].some(([other, otherParts]) => other !== cwd && suffix(otherParts, depth) === suffix(parts, depth))) depth++
    labels.set(cwd, suffix(parts, depth))
  }
  return labels
}

export function groupByCwd(rows: SessionRow[]): ProjectGroup[] {
  const groups = new Map<string, ProjectGroup>()
  for (const row of rows) {
    const cwd = row.cwd ? normalizeCwd(row.cwd) : null
    const key = cwd ?? '∅'
    const existing = groups.get(key)
    if (existing) {
      existing.rows.push(row)
      existing.newest = Math.max(existing.newest, rowActivity(row))
      continue
    }
    groups.set(key, { key, cwd, label: 'No project', rows: [row], newest: rowActivity(row) })
  }
  const labels = projectLabels([...groups.values()].flatMap(group => group.cwd ? [group.cwd] : []))
  for (const group of groups.values()) if (group.cwd) group.label = labels.get(group.cwd)!
  return [...groups.values()].sort((a, b) => b.newest - a.newest)
}

export function visibleOrder(groups: ProjectGroup[], collapsed: ReadonlySet<string>): string[] {
  return groups.flatMap(group => collapsed.has(group.key) ? [] : group.rows.map(row => row.session_id))
}

export function finishedWhileAway(prevRunning: ReadonlySet<string>, nextRunning: ReadonlySet<string>, attached: ReadonlySet<string>): string[] {
  return [...prevRunning].filter(id => !nextRunning.has(id) && !attached.has(id))
}

function subsequence(value: string, query: string): boolean {
  const characters = Array.from(query)
  let index = 0
  for (const character of value.toLowerCase()) if (character === characters[index] && ++index === characters.length) return true
  return characters.length === 0
}

export function rankLocal(rows: SessionRow[], query: string): SessionRow[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return rows
  const titleMatches = rows.filter(row => subsequence(row.title, needle))
  const previewMatches = rows.filter(row => !subsequence(row.title, needle) && subsequence(row.preview ?? '', needle))
  return [...titleMatches, ...previewMatches]
}
