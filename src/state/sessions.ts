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

export function groupByCwd(rows: SessionRow[]): ProjectGroup[] {
  const groups = new Map<string, ProjectGroup>()
  for (const row of rows) {
    const cwd = row.cwd || null
    const key = cwd ?? '∅'
    const existing = groups.get(key)
    if (existing) {
      existing.rows.push(row)
      existing.newest = Math.max(existing.newest, rowActivity(row))
      continue
    }
    const label = cwd ? (cwd.split('/').filter(Boolean).at(-1) ?? cwd) : 'No project'
    groups.set(key, { key, cwd, label, rows: [row], newest: rowActivity(row) })
  }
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
