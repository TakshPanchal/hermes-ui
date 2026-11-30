import { batch, createMemo, createSignal, getOwner, onCleanup } from 'solid-js'
import { DisconnectedError, RpcError, TimeoutError, type GatewayClientLike } from '../gateway/client'
import type { LiveSessionStatus } from '../gateway/contract'
import { readStorage, resolveStorage, writeStorage } from '../lib/storage'
import type { SessionRow } from './types'
import { finishedWhileAway, groupByCwd, mergeFeeds, normalizeCwd, rankLocal, rowActivity, splitArchive, type ProjectGroup } from './sessions'

export interface ProfileSessions { active: SessionRow[]; archive: SessionRow[] }

export interface SessionsStore {
  /** Every listed thread, newest first. With profiles, each row carries the `profile` it was listed under. */
  rows(): SessionRow[]
  /** Projects of the threads outside the Archive. */
  groups(): ProjectGroup[]
  /** The Archive, newest first: threads archived here and threads idle past ARCHIVE_AFTER_MS. */
  archive(): SessionRow[]
  /** One profile's threads, split into active and Archive the same way. */
  ofProfile(profile: string): ProfileSessions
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
  /** What a thread running in the gateway is doing, `waiting` while it asks someone for an answer; null when it is not running there. */
  liveStatus(sessionId: string): LiveSessionStatus | null
  isUnreadAway(sessionId: string): boolean
  clearUnreadAway(sessionId: string): void
  /** Whether older threads remain to load: for one profile, or for any. */
  hasMore(profile?: string): boolean
  loadMore(profile?: string): Promise<void>
  refresh(): Promise<void>
  search(query: string): Promise<SessionRow[]>
  hide(sessionId: string): void
  unhide(sessionId: string): void
  drop(sessionId: string): void
  patch(sessionId: string, fields: Partial<SessionRow>): void
  insert(row: SessionRow): void
  recentCwds(limit: number, profile?: string): string[]
  loadError(): boolean
  dispose(): void
}

/** The one feed of a store that lists without naming a profile. */
const UNSCOPED = ''
const EMPTY: ProfileSessions = { active: [], archive: [] }

export function createSessionsStore(deps: {
  client: GatewayClientLike
  attachedIds: () => string[]
  threadRunning?: (sessionId: string) => boolean | null
  /** Profiles to list, each with its own request; null until they are known. Omitted: one feed that names no profile. */
  profiles?: () => readonly string[] | null
  /** Profile of rows listed before rows carried one (old Archive records). */
  defaultProfile?: () => string
  /** Defaults to 0 because unscoped sessions.changed events refresh every connection. */
  pollMs?: number
  /** Polls `session.active_list` this often while visible, for threads waiting on someone; 0 or omitted: never. */
  statusPollMs?: number
  isVisible?: () => boolean
  storage?: Storage
  now?: () => number
}): SessionsStore {
  const pollMs = deps.pollMs ?? 0
  const statusPollMs = deps.statusPollMs ?? 0
  const isVisible = deps.isVisible ?? (() => document.visibilityState === 'visible')
  const [stored, setStored] = createSignal<Readonly<Record<string, SessionRow[]>>>({})
  const [live, setLive] = createSignal<Readonly<Record<string, SessionRow[]>>>({})
  const [cursors, setCursors] = createSignal<Readonly<Record<string, string | null>>>({})
  const [statuses, setStatuses] = createSignal<ReadonlyMap<string, LiveSessionStatus>>(new Map())
  /** The last `session.active_list` answer of each feed: a feed whose request fails keeps its own. */
  let scopeStatuses: Record<string, [string, LiveSessionStatus][]> = {}
  const [hidden, setHidden] = createSignal<ReadonlySet<string>>(new Set())
  const [hydrated, setHydrated] = createSignal(false)
  const [unreadAway, setUnreadAway] = createSignal<ReadonlySet<string>>(new Set())
  const [loadError, setLoadError] = createSignal(false)
  const storage = resolveStorage(deps.storage)
  const clock = deps.now ?? Date.now
  const [now, setNow] = createSignal(clock())
  const [archived, setArchivedRecords] = createSignal(readArchived(storage))
  let previousRunning = new Set<string>()
  const loadingMore = new Set<string>()
  /** Older pages loaded per feed, so a refresh can list just as deep. */
  const olderPages = new Map<string, number>()
  let refreshing: Promise<void> | null = null
  let rerun: Promise<void> | null = null
  let feedSeq = 0
  let liveSeq = 0
  let statusSeq = 0
  /** Local edits (a rename, a generated title) with the feed generation they were made in: a listing requested before the edit carries the old value. */
  const patches = new Map<string, { fields: Partial<SessionRow>; seq: number }>()
  const patchRows = (rows: SessionRow[]) => patches.size === 0 ? rows : rows.map(row => {
    const patch = patches.get(row.session_id)
    return patch ? { ...row, ...patch.fields } : row
  })

  const scopes = (): readonly string[] | null => deps.profiles ? deps.profiles() : [UNSCOPED]
  const scoped = (scope: string) => scope === UNSCOPED ? {} : { profile: scope }
  const tag = (scope: string, rows: SessionRow[]) => scope === UNSCOPED ? rows : rows.map(row => ({ ...row, profile: scope }))
  const listRows = (lists: Readonly<Record<string, SessionRow[]>>) => Object.values(lists).flat()
  const setArchived = (update: (records: Map<string, ArchivedRecord>) => void) => {
    const next = new Map(archived())
    update(next)
    setArchivedRecords(next)
    writeStorage(storage, ARCHIVED_KEY, JSON.stringify([...next.values()]))
  }
  const merged = createMemo(() => {
    const storedLists = stored()
    const liveLists = live()
    const keys = new Set([...Object.keys(storedLists), ...Object.keys(liveLists)])
    const feed = [...keys].flatMap(key => mergeFeeds(storedLists[key] ?? [], liveLists[key] ?? [])).sort((a, b) => rowActivity(b) - rowActivity(a))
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
  const byProfile = createMemo(() => {
    const profiles = new Map<string, ProfileSessions>()
    const bucket = (row: SessionRow) => {
      const key = row.profile ?? deps.defaultProfile?.() ?? UNSCOPED
      let sessions = profiles.get(key)
      if (!sessions) profiles.set(key, sessions = { active: [], archive: [] })
      return sessions
    }
    for (const row of split().active) bucket(row).active.push(row)
    for (const row of split().archive) bucket(row).archive.push(row)
    return profiles
  })
  /** A thread archived here that a listing made after the archive shows again was unarchived elsewhere. */
  const forgetRestored = (requestedAt: number, rows: SessionRow[]) => {
    const records = archived()
    const restored = rows.filter(row => {
      const at = records.get(row.session_id)?.at
      return at !== undefined && at !== null && at < requestedAt
    })
    if (restored.length) setArchived(next => { for (const row of restored) next.delete(row.session_id) })
  }
  const updateLive = (lists: Readonly<Record<string, SessionRow[]>>) => {
    const nextRunning = new Set(listRows(lists).filter(row => row.running).map(row => row.session_id))
    const finished = finishedWhileAway(previousRunning, nextRunning, new Set(deps.attachedIds()))
    if (finished.length) setUnreadAway(current => new Set([...current, ...finished]))
    previousRunning = nextRunning
    setLive(Object.fromEntries(Object.entries(lists).map(([key, rows]) => [key, patchRows(rows)])))
  }
  const refreshStatuses = async () => {
    if (statusPollMs <= 0) return
    const names = scopes()
    if (!names) return
    const seq = ++statusSeq
    // The gateway answers for one profile at a time: unscoped, only the launch profile's threads.
    const results = await Promise.allSettled(names.map(scope => deps.client.request('session.active_list', scoped(scope))))
    if (seq !== statusSeq) return
    scopeStatuses = Object.fromEntries(names.flatMap((scope, index) => {
      const result = results[index]!
      const entries = result.status === 'fulfilled' ? result.value.sessions.map((item): [string, LiveSessionStatus] => [item.session_key, item.status]) : scopeStatuses[scope]
      return entries ? [[scope, entries]] : []
    }))
    setStatuses(new Map(Object.values(scopeStatuses).flat()))
    const failed = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')
    if (failed) throw failed.reason
  }
  /** The newest stored page and as many older ones as are loaded, so a thread deleted elsewhere leaves the list at any depth. */
  const listStored = async (scope: string, depth: number) => {
    const params = { ...scoped(scope), scope: 'stored', limit: 200, picker: true } as const
    let page = await deps.client.request('session.list', params)
    const sessions = [...page.sessions]
    let older = 0
    for (; older < depth && page.next_cursor; older++) {
      page = await deps.client.request('session.list', { ...params, cursor: page.next_cursor })
      const known = new Set(sessions.map(row => row.session_id))
      sessions.push(...page.sessions.filter(row => !known.has(row.session_id)))
    }
    return { sessions, next_cursor: page.next_cursor ?? null, older }
  }
  const runRefresh = async () => {
    const names = scopes()
    if (!names) return
    const seq = ++feedSeq
    const liveRequestSeq = ++liveSeq
    const requestedAt = clock()
    const depths = names.map(scope => olderPages.get(scope) ?? 0)
    void refreshStatuses().catch(() => undefined)
    try {
      const results = await Promise.all(names.map((scope, index) => Promise.all([
        listStored(scope, depths[index]!),
        deps.client.request('session.list', { ...scoped(scope), scope: 'live', limit: 200 }),
      ])))
      if (seq !== feedSeq) return
      batch(() => {
        for (const [sessionId, patch] of patches) if (patch.seq < seq) patches.delete(sessionId)
        const nextStored: Record<string, SessionRow[]> = {}
        const nextCursors: Record<string, string | null> = {}
        const nextLive: Record<string, SessionRow[]> = {}
        names.forEach((scope, index) => {
          const [storedResult, liveResult] = results[index]!
          const storedRows = patchRows(tag(scope, storedResult.sessions))
          if ((olderPages.get(scope) ?? 0) !== depths[index]) {
            // An older page arrived while this listing was in flight: it stays, and the next refresh lists that deep.
            const fresh = new Set(storedRows.map(row => row.session_id))
            nextStored[scope] = [...storedRows, ...(stored()[scope] ?? []).filter(row => !fresh.has(row.session_id))]
            nextCursors[scope] = cursors()[scope] ?? null
          } else {
            nextStored[scope] = storedRows
            nextCursors[scope] = storedResult.next_cursor
            olderPages.set(scope, storedResult.older)
          }
          nextLive[scope] = tag(scope, liveResult.sessions)
        })
        setStored(nextStored)
        setCursors(nextCursors)
        setHydrated(true)
        setLoadError(false)
        if (liveRequestSeq === liveSeq) updateLive(nextLive)
        forgetRestored(requestedAt, [...listRows(nextStored), ...listRows(nextLive)])
      })
    } catch (error) {
      if (seq === feedSeq) setLoadError(true)
      throw error
    }
  }
  /** One listing in flight; calls made meanwhile share a single rerun after it, which lists what changed since it began. */
  const refresh = (): Promise<void> => {
    if (!refreshing) return refreshing = runRefresh().finally(() => { refreshing = null })
    return rerun ??= refreshing.catch(() => undefined).then(() => {
      rerun = null
      return refresh()
    })
  }
  const loadMore = async (scope = UNSCOPED) => {
    const next = cursors()[scope]
    if (!next || loadingMore.has(scope)) return
    loadingMore.add(scope)
    try {
      const result = await deps.client.request('session.list', { ...scoped(scope), scope: 'stored', limit: 200, picker: true, cursor: next })
      // A refresh meanwhile does not void the page: it is added to whatever rows are listed now. Only a feed that is gone drops it.
      if (!scopes()?.includes(scope)) return
      setStored(current => {
        const rows = current[scope] ?? []
        const known = new Set(rows.map(row => row.session_id))
        return { ...current, [scope]: [...rows, ...patchRows(tag(scope, result.sessions)).filter(row => !known.has(row.session_id))] }
      })
      setCursors(current => ({ ...current, [scope]: result.next_cursor ?? null }))
      olderPages.set(scope, (olderPages.get(scope) ?? 0) + 1)
    } finally {
      loadingMore.delete(scope)
    }
  }
  const search = async (query: string) => {
    const local = rankLocal(merged(), query)
    const results = await Promise.all((scopes() ?? []).map(scope =>
      deps.client.request('session.list', { ...scoped(scope), scope: 'stored', query, picker: true, limit: 50 }).then(result => tag(scope, result.sessions))))
    const liveById = new Map(listRows(live()).map(row => [row.session_id, row]))
    const remote = results.flat()
      .filter(row => !hidden().has(row.session_id))
      .map(row => {
        const liveRow = liveById.get(row.session_id)
        return liveRow ? { ...row, running: liveRow.running } : row
      })
    const remoteIds = new Set(remote.map(row => row.session_id))
    return [...remote, ...local.filter(row => !remoteIds.has(row.session_id))]
  }
  const quietly = (work: () => Promise<void>, what: string) => {
    void work().catch(error => {
      if (error instanceof DisconnectedError || error instanceof TimeoutError || error instanceof RpcError) return
      console.error(`Could not refresh ${what}`, error)
    })
  }
  const refreshInBackground = () => quietly(refresh, 'sessions')
  const offEvent = deps.client.onEvent(event => { if (event.type === 'sessions.changed') refreshInBackground() })
  const offReady = deps.client.onReady(refreshInBackground)
  const poll = pollMs > 0
    ? window.setInterval(() => {
      const names = scopes()
      if (!isVisible() || !names) return
      const seq = ++liveSeq
      void Promise.all(names.map(scope => deps.client.request('session.list', { ...scoped(scope), scope: 'live', limit: 200 }).then(result => tag(scope, result.sessions))))
        .then(results => { if (seq === liveSeq) updateLive(Object.fromEntries(names.map((scope, index) => [scope, results[index]!]))) })
        .catch(() => undefined)
    }, pollMs)
    : undefined
  const statusPoll = statusPollMs > 0
    ? window.setInterval(() => { if (isVisible()) quietly(refreshStatuses, 'live status') }, statusPollMs)
    : undefined
  const clockTimer = window.setInterval(() => setNow(clock()), 60_000)
  const dispose = () => {
    offEvent()
    offReady()
    if (poll !== undefined) window.clearInterval(poll)
    if (statusPoll !== undefined) window.clearInterval(statusPoll)
    window.clearInterval(clockTimer)
  }
  if (getOwner()) onCleanup(dispose)
  const withoutSession = (lists: Readonly<Record<string, SessionRow[]>>, sessionId: string) =>
    Object.fromEntries(Object.entries(lists).map(([key, rows]) => [key, rows.filter(row => row.session_id !== sessionId)]))

  return {
    rows: merged,
    groups,
    archive: () => split().archive,
    ofProfile: profile => byProfile().get(profile) ?? EMPTY,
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
      if (!listRows(stored()).some(listed) && !listRows(live()).some(listed)) {
        const scope = record.row.profile ?? UNSCOPED
        setStored(current => ({ ...current, [scope]: [record.row, ...current[scope] ?? []] }))
      }
    },
    now,
    hydrated,
    row: sessionId => merged().find(row => row.session_id === sessionId),
    isRunning: sessionId => {
      const localRunning = deps.threadRunning?.(sessionId)
      return localRunning === undefined || localRunning === null
        ? listRows(live()).some(row => row.session_id === sessionId && row.running)
        : localRunning
    },
    liveStatus: sessionId => statuses().get(sessionId) ?? null,
    isUnreadAway: sessionId => unreadAway().has(sessionId),
    clearUnreadAway: sessionId => setUnreadAway(current => {
      const next = new Set(current)
      next.delete(sessionId)
      return next
    }),
    hasMore: profile => profile === undefined
      ? Object.values(cursors()).some(cursor => cursor !== null)
      : (cursors()[profile] ?? null) !== null,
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
      patches.delete(sessionId)
      setStored(current => withoutSession(current, sessionId))
      setLive(current => withoutSession(current, sessionId))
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
      patches.set(sessionId, { fields: { ...patches.get(sessionId)?.fields, ...fields }, seq: feedSeq })
      const withFields = (lists: Readonly<Record<string, SessionRow[]>>) => Object.fromEntries(Object.entries(lists).map(([key, rows]) => [key, rows.map(row => row.session_id === sessionId ? { ...row, ...fields } : row)]))
      setStored(withFields)
      setLive(withFields)
      const record = archived().get(sessionId)
      if (record) setArchived(next => next.set(sessionId, { ...record, row: { ...record.row, ...fields } }))
    },
    insert: row => {
      const scope = row.profile ?? UNSCOPED
      setStored(current => ({ ...current, [scope]: [row, ...(current[scope] ?? []).filter(existing => existing.session_id !== row.session_id)] }))
    },
    recentCwds: (limit, profile) => [...new Set(merged()
      .filter(row => profile === undefined || (row.profile ?? deps.defaultProfile?.()) === profile)
      .map(row => row.cwd).filter((cwd): cwd is string => typeof cwd === 'string' && cwd.trim() !== '').map(normalizeCwd))].slice(0, limit),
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
