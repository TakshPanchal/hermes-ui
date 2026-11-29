import { batch, createMemo, createSignal, getOwner, onCleanup } from 'solid-js'
import { DisconnectedError, RpcError, TimeoutError, type GatewayClientLike } from '../gateway/client'
import { readStorage, resolveStorage, writeStorage } from '../lib/storage'
import type { SessionRow } from './types'
import { finishedWhileAway, groupByCwd, mergeFeeds, normalizeCwd, rankLocal, rowActivity, splitArchive, type ProjectGroup } from './sessions'

export interface SessionsStore {
  rows(): SessionRow[]
  /** Projects of the threads outside the Archive. */
  groups(): ProjectGroup[]
  /** The sidebar's Archive, newest first: threads archived here and threads idle past ARCHIVE_AFTER_MS. */
  archive(): SessionRow[]
  /** Whether the thread was archived from this browser. The gateway lists archived threads nowhere, so only these are known. */
  isArchived(sessionId: string): boolean
  /** Moves a thread to the Archive ahead of the gateway; settleArchived marks the gateway's confirmation. */
  markArchived(sessionId: string): void
  settleArchived(sessionId: string): void
  unmarkArchived(sessionId: string): void
  /** Wall-clock milliseconds, refreshed every minute: drives relative times and idle archiving. */
  now(): number
  hydrated(): boolean
  row(sessionId: string): SessionRow | undefined
  isRunning(sessionId: string): boolean
  isUnreadAway(sessionId: string): boolean
  clearUnreadAway(sessionId: string): void
  hasMore(): boolean
  loadMore(): Promise<void>
  refresh(): Promise<void>
  search(query: string): Promise<SessionRow[]>
  hide(sessionId: string): void
  unhide(sessionId: string): void
  drop(sessionId: string): void
  patch(sessionId: string, fields: Partial<SessionRow>): void
  insert(row: SessionRow): void
  recentCwds(limit: number): string[]
  loadError(): boolean
  dispose(): void
}

export function createSessionsStore(deps: {
  client: GatewayClientLike
  attachedIds: () => string[]
  threadRunning?: (sessionId: string) => boolean | null
  /** Defaults to 0 because unscoped sessions.changed events refresh every connection. */
  pollMs?: number
  isVisible?: () => boolean
  storage?: Storage
  now?: () => number
}): SessionsStore {
  const pollMs = deps.pollMs ?? 0
  const isVisible = deps.isVisible ?? (() => document.visibilityState === 'visible')
  const [stored, setStored] = createSignal<SessionRow[]>([])
  const [live, setLive] = createSignal<SessionRow[]>([])
  const [cursor, setCursor] = createSignal<string | null>(null)
  const [hidden, setHidden] = createSignal<ReadonlySet<string>>(new Set())
  const [hydrated, setHydrated] = createSignal(false)
  const [unreadAway, setUnreadAway] = createSignal<ReadonlySet<string>>(new Set())
  const [loadError, setLoadError] = createSignal(false)
  const storage = resolveStorage(deps.storage)
  const clock = deps.now ?? Date.now
  const [now, setNow] = createSignal(clock())
  const [archived, setArchivedRecords] = createSignal(readArchived(storage))
  let previousRunning = new Set<string>()
  let loadingMore = false
  let pagesLoaded = false
  let feedSeq = 0
  let liveSeq = 0

  const setArchived = (update: (records: Map<string, ArchivedRecord>) => void) => {
    const next = new Map(archived())
    update(next)
    setArchivedRecords(next)
    writeStorage(storage, ARCHIVED_KEY, JSON.stringify([...next.values()]))
  }
  const merged = createMemo(() => {
    const feed = mergeFeeds(stored(), live())
    const listed = new Set(feed.map(row => row.session_id))
    const unlisted = [...archived().values()].map(record => record.row).filter(row => !listed.has(row.session_id))
    const rows = unlisted.length ? [...feed, ...unlisted].sort((a, b) => rowActivity(b) - rowActivity(a)) : feed
    return rows.filter(row => !hidden().has(row.session_id))
  })
  // The minute clock must not rebuild groups unless a thread actually moves: new group objects remount the sidebar, closing open menus and renames.
  const split = createMemo(() => splitArchive(merged(), archived(), now()), undefined, {
    equals: (previous, next) => sameRows(previous.active, next.active) && sameRows(previous.archive, next.archive),
  })
  const groups = createMemo(() => groupByCwd(split().active))
  /** A thread archived here that a listing made after the archive shows again was unarchived elsewhere. */
  const forgetRestored = (requestedAt: number, rows: SessionRow[]) => {
    const records = archived()
    const restored = rows.filter(row => {
      const at = records.get(row.session_id)?.at
      return at !== undefined && at !== null && at < requestedAt
    })
    if (restored.length) setArchived(next => { for (const row of restored) next.delete(row.session_id) })
  }
  const updateLive = (rows: SessionRow[]) => {
    const nextRunning = new Set(rows.filter(row => row.running).map(row => row.session_id))
    const finished = finishedWhileAway(previousRunning, nextRunning, new Set(deps.attachedIds()))
    if (finished.length) setUnreadAway(current => new Set([...current, ...finished]))
    previousRunning = nextRunning
    setLive(rows)
  }
  const refresh = async () => {
    const seq = ++feedSeq
    const liveRequestSeq = ++liveSeq
    const requestedAt = clock()
    try {
      const [storedResult, liveResult] = await Promise.all([
        deps.client.request('session.list', { scope: 'stored', limit: 200, picker: true }),
        deps.client.request('session.list', { scope: 'live', limit: 200 }),
      ])
      if (seq !== feedSeq) return
      batch(() => {
        if (pagesLoaded) {
          // Older pages the user scrolled in stay; only the newest page is replaced.
          const fresh = new Set(storedResult.sessions.map(row => row.session_id))
          setStored(current => [...storedResult.sessions, ...current.filter(row => !fresh.has(row.session_id))])
        } else {
          setStored(storedResult.sessions)
          setCursor(storedResult.next_cursor ?? null)
        }
        setHydrated(true)
        setLoadError(false)
        if (liveRequestSeq === liveSeq) updateLive(liveResult.sessions)
        forgetRestored(requestedAt, [...storedResult.sessions, ...liveResult.sessions])
      })
    } catch (error) {
      if (seq === feedSeq) setLoadError(true)
      throw error
    }
  }
  const loadMore = async () => {
    const next = cursor()
    if (!next || loadingMore) return
    const seq = feedSeq
    loadingMore = true
    try {
      const result = await deps.client.request('session.list', { scope: 'stored', limit: 200, picker: true, cursor: next })
      if (seq !== feedSeq) return
      setStored(current => {
        const known = new Set(current.map(row => row.session_id))
        return [...current, ...result.sessions.filter(row => !known.has(row.session_id))]
      })
      setCursor(result.next_cursor ?? null)
      pagesLoaded = true
    } finally {
      loadingMore = false
    }
  }
  const search = async (query: string) => {
    const local = rankLocal(merged(), query)
    const result = await deps.client.request('session.list', { scope: 'stored', query, picker: true, limit: 50 })
    const liveById = new Map(live().map(row => [row.session_id, row]))
    const remote = result.sessions
      .filter(row => !hidden().has(row.session_id))
      .map(row => {
        const liveRow = liveById.get(row.session_id)
        return liveRow ? { ...row, running: liveRow.running } : row
      })
    const remoteIds = new Set(remote.map(row => row.session_id))
    return [...remote, ...local.filter(row => !remoteIds.has(row.session_id))]
  }
  const refreshInBackground = () => {
    void refresh().catch(error => {
      if (error instanceof DisconnectedError || error instanceof TimeoutError || error instanceof RpcError) return
      console.error('Could not refresh sessions', error)
    })
  }
  const offEvent = deps.client.onEvent(event => { if (event.type === 'sessions.changed') refreshInBackground() })
  const offReady = deps.client.onReady(refreshInBackground)
  const poll = pollMs > 0
    ? window.setInterval(() => {
      if (!isVisible()) return
      const seq = ++liveSeq
      void deps.client.request('session.list', { scope: 'live', limit: 200 })
        .then(result => { if (seq === liveSeq) updateLive(result.sessions) })
        .catch(() => undefined)
    }, pollMs)
    : undefined
  const clockTimer = window.setInterval(() => setNow(clock()), 60_000)
  const dispose = () => {
    offEvent()
    offReady()
    if (poll !== undefined) window.clearInterval(poll)
    window.clearInterval(clockTimer)
  }
  if (getOwner()) onCleanup(dispose)

  return {
    rows: merged,
    groups,
    archive: () => split().archive,
    isArchived: sessionId => archived().has(sessionId),
    markArchived: sessionId => {
      const row = merged().find(candidate => candidate.session_id === sessionId)
      if (row) setArchived(next => next.set(sessionId, { row, at: null }))
    },
    settleArchived: sessionId => {
      const record = archived().get(sessionId)
      if (record) setArchived(next => next.set(sessionId, { row: record.row, at: clock() }))
    },
    unmarkArchived: sessionId => {
      const record = archived().get(sessionId)
      if (!record) return
      setArchived(next => next.delete(sessionId))
      // Put the row back at once: the gateway's lists only show it again on their next refresh.
      const listed = (row: SessionRow) => row.session_id === sessionId
      if (!stored().some(listed) && !live().some(listed)) setStored(rows => [record.row, ...rows])
    },
    now,
    hydrated,
    row: sessionId => merged().find(row => row.session_id === sessionId),
    isRunning: sessionId => {
      const localRunning = deps.threadRunning?.(sessionId)
      return localRunning === undefined || localRunning === null
        ? live().some(row => row.session_id === sessionId && row.running)
        : localRunning
    },
    isUnreadAway: sessionId => unreadAway().has(sessionId),
    clearUnreadAway: sessionId => setUnreadAway(current => {
      const next = new Set(current)
      next.delete(sessionId)
      return next
    }),
    hasMore: () => cursor() !== null,
    loadMore,
    refresh,
    search,
    hide: sessionId => setHidden(current => new Set(current).add(sessionId)),
    unhide: sessionId => setHidden(current => {
      const next = new Set(current)
      next.delete(sessionId)
      return next
    }),
    drop: sessionId => {
      setStored(rows => rows.filter(row => row.session_id !== sessionId))
      setLive(rows => rows.filter(row => row.session_id !== sessionId))
      setHidden(current => {
        const next = new Set(current)
        next.delete(sessionId)
        return next
      })
      setUnreadAway(current => {
        const next = new Set(current)
        next.delete(sessionId)
        return next
      })
      if (archived().has(sessionId)) setArchived(next => next.delete(sessionId))
    },
    patch: (sessionId, fields) => {
      setStored(rows => rows.map(row => row.session_id === sessionId ? { ...row, ...fields } : row))
      const record = archived().get(sessionId)
      if (record) setArchived(next => next.set(sessionId, { ...record, row: { ...record.row, ...fields } }))
    },
    insert: row => setStored(rows => [row, ...rows.filter(current => current.session_id !== row.session_id)]),
    recentCwds: limit => [...new Set(merged().map(row => row.cwd).filter((cwd): cwd is string => typeof cwd === 'string' && cwd.trim() !== '').map(normalizeCwd))].slice(0, limit),
    loadError,
    dispose,
  }
}

const ARCHIVED_KEY = 'hermes-ui.archived'

/** A thread archived from this browser; `at` is when the gateway confirmed it, `null` while that is pending. */
interface ArchivedRecord { row: SessionRow; at: number | null }

function sameRows(a: SessionRow[], b: SessionRow[]): boolean {
  return a.length === b.length && a.every((row, index) => row === b[index])
}

function readArchived(storage: Storage | undefined): ReadonlyMap<string, ArchivedRecord> {
  try {
    const value: unknown = JSON.parse(readStorage(storage, ARCHIVED_KEY) ?? '[]')
    const records = new Map<string, ArchivedRecord>()
    for (const item of Array.isArray(value) ? value as { row?: Partial<SessionRow>; at?: unknown }[] : []) {
      if (typeof item?.row?.session_id !== 'string') continue
      // A record still pending when the page closed meets its first listing as confirmed long ago, so it is dropped if the archive never landed.
      records.set(item.row.session_id, { row: item.row as SessionRow, at: typeof item.at === 'number' ? item.at : 0 })
    }
    return records
  } catch {
    return new Map()
  }
}
