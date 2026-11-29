import { batch, createMemo, createSignal, getOwner, onCleanup } from 'solid-js'
import { DisconnectedError, RpcError, TimeoutError, type GatewayClientLike } from '../gateway/client'
import type { SessionRow } from './types'
import { finishedWhileAway, groupByCwd, mergeFeeds, normalizeCwd, rankLocal, type ProjectGroup } from './sessions'

export interface SessionsStore {
  rows(): SessionRow[]
  groups(): ProjectGroup[]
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
  let previousRunning = new Set<string>()
  let loadingMore = false
  let pagesLoaded = false
  let feedSeq = 0
  let liveSeq = 0

  const merged = createMemo(() => mergeFeeds(stored(), live()).filter(row => !hidden().has(row.session_id)))
  const groups = createMemo(() => groupByCwd(merged()))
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
  const dispose = () => {
    offEvent()
    offReady()
    if (poll !== undefined) window.clearInterval(poll)
  }
  if (getOwner()) onCleanup(dispose)

  return {
    rows: merged,
    groups,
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
    },
    patch: (sessionId, fields) => setStored(rows => rows.map(row => row.session_id === sessionId ? { ...row, ...fields } : row)),
    insert: row => setStored(rows => [row, ...rows.filter(current => current.session_id !== row.session_id)]),
    recentCwds: limit => [...new Set(merged().map(row => row.cwd).filter((cwd): cwd is string => typeof cwd === 'string' && cwd.trim() !== '').map(normalizeCwd))].slice(0, limit),
    loadError,
    dispose,
  }
}