import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { DisconnectedError, TimeoutError, type GatewayClientLike } from '../../../src/gateway/client'
import type { SessionRow } from '../../../src/state/types'
import { createSessionsStore } from '../../../src/state/sessions-store'

interface ListFixture {
  sessions: SessionRow[]
  scope: 'stored' | 'live'
  next_cursor?: string | null
}

const storedFixture = JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/gateway/list-stored-picker.json'), 'utf8')) as ListFixture
const liveFixture = JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/gateway/list-live.json'), 'utf8')) as ListFixture
const storedPage = { ...storedFixture.sessions[0]!, session_id: 'fixture-page-6', id: 'fixture-page-6', title: 'Page six' }

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(resolvePromise => { resolve = resolvePromise })
  return { promise, resolve }
}

function memoryStorage(values: Map<string, string>): Storage {
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  } as Storage
}

const ids = (rows: SessionRow[]) => rows.map(row => row.session_id)
const groupedIds = (store: { groups(): { rows: SessionRow[] }[] }) => store.groups().flatMap(group => ids(group.rows))

function fakeClient(): GatewayClientLike & { emitReady(): void; emitChanged(): void; calls: unknown[]; setLiveRows(rows: SessionRow[]): void; setStoredRows(rows: SessionRow[]): void } {
  const ready = new Set<(info: { replayEpoch: string; previousReplayEpoch: string | null; reconnected: boolean }) => void>()
  const events = new Set<(event: never) => void>()
  const calls: unknown[] = []
  let storedRows = storedFixture.sessions
  let liveRows = liveFixture.sessions
  return {
    status: 'ready', calls,
    request: async (method, params) => {
      calls.push({ method, params })
      const list = params as { scope?: 'stored' | 'live'; cursor?: string | null; query?: string | null }
      if (method === 'session.list' && list.scope === 'stored') {
        if (list.cursor) return { sessions: [storedPage], scope: 'stored', next_cursor: null } as never
        if (list.query) return { sessions: [storedRows[0]!], scope: 'stored', next_cursor: null } as never
        return { sessions: storedRows, scope: 'stored', next_cursor: 'next' } as never
      }
      return { sessions: liveRows, scope: 'live', next_cursor: null } as never
    },
    onEvent(handler) { events.add(handler as (event: never) => void); return () => events.delete(handler as (event: never) => void) },
    onStatus() { return () => undefined },
    onReady(handler) { ready.add(handler); return () => ready.delete(handler) },
    emitReady() { for (const handler of ready) handler({ replayEpoch: 'r1', previousReplayEpoch: null, reconnected: false }) },
    emitChanged() { for (const handler of events) handler({ type: 'sessions.changed', session_id: '' } as never) },
    setLiveRows(rows) { liveRows = rows },
    setStoredRows(rows) { storedRows = rows },
  }
}

describe('createSessionsStore', () => {
  it('loads recorded feeds, pages, searches, hides, and patches stored rows', async () => {
    const client = fakeClient()
    const store = createSessionsStore({ client, attachedIds: () => [], pollMs: 0 })
    await store.refresh()
    expect(store.rows().map(item => item.session_id)).toEqual([
      'fixture-session-1', 'fixture-session-2', 'fixture-session-3', 'fixture-session-4', 'fixture-session-5',
    ])
    expect(store.hasMore()).toBe(true)
    await store.loadMore()
    expect(store.rows().map(item => item.session_id)).toContain('fixture-page-6')
    expect((await store.search('fixture')).map(item => item.session_id)).toContain('fixture-session-1')
    store.hide('fixture-session-1')
    expect(store.row('fixture-session-1')).toBeUndefined()
    store.unhide('fixture-session-1')
    store.patch('fixture-session-1', { title: 'Renamed' })
    expect(store.row('fixture-session-1')?.title).toBe('Renamed')
    store.dispose()
  })

  it('keeps older pages the user loaded when the list refreshes', async () => {
    const client = fakeClient()
    const store = createSessionsStore({ client, attachedIds: () => [] })
    await store.refresh()
    await store.loadMore()
    expect(store.rows().some(row => row.session_id === 'fixture-page-6')).toBe(true)

    await store.refresh()

    expect(store.rows().some(row => row.session_id === 'fixture-page-6')).toBe(true)
    expect(store.hasMore()).toBe(false)
  })

  it('marks stored data hydrated after its first successful refresh', async () => {
    const store = createSessionsStore({ client: fakeClient(), attachedIds: () => [], pollMs: 0 })

    expect(store.hydrated()).toBe(false)
    await store.refresh()
    expect(store.hydrated()).toBe(true)
    store.dispose()
  })

  it('keeps only nonblank stored CWDs when live rows omit stored fields', async () => {
    const client = fakeClient()
    client.setStoredRows([
      { ...storedFixture.sessions[0]!, session_id: 'stored-null', id: 'stored-null', title: '', cwd: null },
      { ...storedFixture.sessions[1]!, session_id: 'stored-cwd', id: 'stored-cwd', cwd: '/tmp/recent' },
    ])
    client.setLiveRows([{ ...liveFixture.sessions[0]!, session_id: 'live-omitted', id: 'live-omitted', title: '' }])
    const store = createSessionsStore({ client, attachedIds: () => [], pollMs: 0 })

    await store.refresh()

    expect(store.recentCwds(8)).toEqual(['/tmp/recent'])
    store.dispose()
  })

  it('marks a failed initial refresh and clears the error after retrying', async () => {
    const client = fakeClient()
    const store = createSessionsStore({ client, attachedIds: () => [], pollMs: 0 })
    const request = vi.spyOn(client, 'request').mockRejectedValueOnce(new TimeoutError('session.list'))

    await expect(store.refresh()).rejects.toBeInstanceOf(TimeoutError)
    expect(store.loadError()).toBe(true)

    request.mockRestore()
    await store.refresh()
    expect(store.loadError()).toBe(false)
    store.dispose()
  })

  it('marks a live session that finishes while away as unread', async () => {
    const client = fakeClient()
    const store = createSessionsStore({ client, attachedIds: () => [], pollMs: 0 })
    client.setLiveRows([{ ...liveFixture.sessions[0]!, running: true }])
    await store.refresh()
    client.setLiveRows([])
    await store.refresh()
    expect(store.isUnreadAway('fixture-session-1')).toBe(true)
    store.clearUnreadAway('fixture-session-1')
    expect(store.isUnreadAway('fixture-session-1')).toBe(false)
    client.setLiveRows([{ ...liveFixture.sessions[0]!, running: true }])
    await store.refresh()
    client.setLiveRows([])
    await store.refresh()
    store.drop('fixture-session-1')
    expect(store.isUnreadAway('fixture-session-1')).toBe(false)
    store.dispose()
  })

  it('prefers an attached thread running predicate over live rows', async () => {
    const client = fakeClient()
    client.setLiveRows([{ ...liveFixture.sessions[0]!, running: false }])
    let attached: boolean | null = true
    const store = createSessionsStore({ client, attachedIds: () => ['fixture-session-1'], threadRunning: () => attached, pollMs: 0 })

    await store.refresh()

    expect(store.isRunning('fixture-session-1')).toBe(true)
    attached = false
    expect(store.isRunning('fixture-session-1')).toBe(false)
    client.setLiveRows([{ ...liveFixture.sessions[0]!, running: true }])
    await store.refresh()
    attached = null
    expect(store.isRunning('fixture-session-1')).toBe(true)
    store.dispose()
  })

  it('refreshes all feeds for unscoped changes and readiness', async () => {
    const client = fakeClient()
    const store = createSessionsStore({ client, attachedIds: () => [], pollMs: 0 })
    client.emitChanged()
    expect(client.calls).toHaveLength(2)
    client.emitReady()
    await vi.waitFor(() => expect(client.calls).toHaveLength(4))
    store.dispose()
  })

  it('only polls a visible live feed when polling is enabled', async () => {
    vi.useFakeTimers()
    try {
      const disabledClient = fakeClient()
      const disabledStore = createSessionsStore({ client: disabledClient, attachedIds: () => [] })
      await vi.advanceTimersByTimeAsync(100)
      expect(disabledClient.calls).toHaveLength(0)
      disabledStore.dispose()

      const client = fakeClient()
      const store = createSessionsStore({ client, attachedIds: () => [], pollMs: 25, isVisible: () => true })
      await vi.advanceTimersByTimeAsync(25)
      expect(client.calls).toEqual([{ method: 'session.list', params: { scope: 'live', limit: 200 } }])
      store.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('runs one refresh at a time and reruns once for the calls made meanwhile', async () => {
    const replies = [deferred<ListFixture>(), deferred<ListFixture>(), deferred<ListFixture>(), deferred<ListFixture>()]
    let requests = 0
    const client: GatewayClientLike = {
      status: 'ready',
      request: () => replies[requests++]!.promise as never,
      onEvent: () => () => undefined,
      onStatus: () => () => undefined,
      onReady: () => () => undefined,
    }
    const store = createSessionsStore({ client, attachedIds: () => [], pollMs: 0 })
    const first = store.refresh()
    const second = store.refresh()
    const third = store.refresh()
    expect(third).toBe(second)
    expect(requests).toBe(2)
    replies[0]!.resolve({ sessions: [{ ...storedFixture.sessions[0]!, title: 'First refresh' }], scope: 'stored', next_cursor: null })
    replies[1]!.resolve({ sessions: [], scope: 'live' })
    await first
    expect(store.rows().map(row => row.title)).toEqual(['First refresh'])
    await vi.waitFor(() => expect(requests).toBe(4))
    replies[2]!.resolve({ sessions: [{ ...storedFixture.sessions[1]!, title: 'Second refresh' }], scope: 'stored', next_cursor: null })
    replies[3]!.resolve({ sessions: [], scope: 'live' })
    await second
    expect(store.rows().map(row => row.title)).toEqual(['Second refresh'])
    expect(requests).toBe(4)
    store.dispose()
  })

  it('reruns after a refresh that failed', async () => {
    const client = fakeClient()
    const request = client.request
    let fail = true
    client.request = (async (method: never, params: never) => {
      if (fail) throw new DisconnectedError()
      return request(method, params)
    }) as typeof client.request
    const store = createSessionsStore({ client, attachedIds: () => [] })
    const first = store.refresh()
    const second = store.refresh()
    fail = false
    await expect(first).rejects.toBeInstanceOf(DisconnectedError)
    await second
    expect(store.hydrated()).toBe(true)
    expect(store.loadError()).toBe(false)
    store.dispose()
  })

  it('keeps an older page that loads while a refresh runs', async () => {
    const client = fakeClient()
    const request = client.request
    const older = deferred<ListFixture>()
    client.request = ((method: never, params: { cursor?: string }) => params.cursor ? older.promise : request(method, params as never)) as typeof client.request
    const store = createSessionsStore({ client, attachedIds: () => [] })
    await store.refresh()

    const loading = store.loadMore()
    await store.refresh()
    older.resolve({ sessions: [storedPage], scope: 'stored', next_cursor: null })
    await loading

    expect(ids(store.rows())).toContain('fixture-page-6')
    expect(store.hasMore()).toBe(false)
    await store.refresh()
    expect(ids(store.rows())).toContain('fixture-page-6')
    store.dispose()
  })

  it('keeps an older page that lands before a refresh already in flight', async () => {
    const client = fakeClient()
    const store = createSessionsStore({ client, attachedIds: () => [] })
    await store.refresh()

    const refreshing = store.refresh()
    await store.loadMore()
    await refreshing

    expect(ids(store.rows())).toContain('fixture-page-6')
    expect(store.hasMore()).toBe(false)
    store.dispose()
  })

  it('drops threads deleted elsewhere after older pages were loaded', async () => {
    const client = fakeClient()
    const request = client.request
    const olderPage = { ...storedPage, session_id: 'fixture-page-7', id: 'fixture-page-7' }
    let older: SessionRow[] = [storedPage, olderPage]
    client.request = (async (method: never, params: { cursor?: string }) => params.cursor
      ? { sessions: older, scope: 'stored', next_cursor: null }
      : request(method, params as never)) as typeof client.request
    client.setLiveRows([])
    const store = createSessionsStore({ client, attachedIds: () => [] })
    await store.refresh()
    await store.loadMore()
    expect(ids(store.rows())).toEqual(expect.arrayContaining(['fixture-session-2', 'fixture-page-6', 'fixture-page-7']))

    client.setStoredRows(storedFixture.sessions.filter(row => row.session_id !== 'fixture-session-2'))
    older = [olderPage]
    await store.refresh()

    expect(ids(store.rows())).toContain('fixture-page-7')
    expect(ids(store.rows())).not.toContain('fixture-session-2')
    expect(ids(store.rows())).not.toContain('fixture-page-6')
    store.dispose()
  })

  it('asks every profile for its live statuses and keeps a failed profile\'s last answer', async () => {
    const client = fakeClient()
    const request = client.request
    const active: Record<string, { session_key: string; status: string }[] | null> = {
      default: [{ session_key: 'd1', status: 'working' }],
      eng: [{ session_key: 'e1', status: 'waiting' }],
    }
    client.request = (async (method: string, params: { profile?: string }) => {
      if (method !== 'session.active_list') return request(method as never, params as never)
      client.calls.push({ method, params })
      const sessions = active[params.profile ?? '']
      if (!sessions) throw new DisconnectedError()
      return { sessions }
    }) as typeof client.request
    const store = createSessionsStore({ client, attachedIds: () => [], profiles: () => ['default', 'eng'], statusPollMs: 60_000, isVisible: () => true })
    await store.refresh()

    await vi.waitFor(() => expect(store.liveStatus('e1')).toBe('waiting'))
    expect(store.liveStatus('d1')).toBe('working')
    expect(client.calls.filter(call => (call as { method: string }).method === 'session.active_list')).toEqual([
      { method: 'session.active_list', params: { profile: 'default' } },
      { method: 'session.active_list', params: { profile: 'eng' } },
    ])

    active.default = [{ session_key: 'd2', status: 'streaming' }]
    active.eng = null
    await store.refresh()

    await vi.waitFor(() => expect(store.liveStatus('d2')).toBe('streaming'))
    expect(store.liveStatus('d1')).toBeNull()
    expect(store.liveStatus('e1')).toBe('waiting')
    store.dispose()
  })

  it('asks for live statuses without a profile when it lists without one', async () => {
    const client = fakeClient()
    const request = client.request
    client.request = (async (method: string, params: never) => {
      if (method !== 'session.active_list') return request(method as never, params)
      client.calls.push({ method, params })
      return { sessions: [{ session_key: 'u1', status: 'waiting' }] }
    }) as typeof client.request
    const store = createSessionsStore({ client, attachedIds: () => [], statusPollMs: 60_000, isVisible: () => true })
    await store.refresh()

    await vi.waitFor(() => expect(store.liveStatus('u1')).toBe('waiting'))
    expect(client.calls).toContainEqual({ method: 'session.active_list', params: {} })
    store.dispose()
  })

  it('keeps a patched title when a refresh started before it resolves with the old one', async () => {
    const replies = [deferred<ListFixture>(), deferred<ListFixture>(), deferred<ListFixture>(), deferred<ListFixture>()]
    const pending = [...replies]
    const client: GatewayClientLike = {
      status: 'ready',
      request: () => pending.shift()!.promise as never,
      onEvent: () => () => undefined,
      onStatus: () => () => undefined,
      onReady: () => () => undefined,
    }
    const untitled = { ...storedFixture.sessions[0]!, title: '' }
    const store = createSessionsStore({ client, attachedIds: () => [], pollMs: 0 })

    const stale = store.refresh()
    store.patch(untitled.session_id, { title: 'Recap last session' })
    replies[0]!.resolve({ sessions: [untitled], scope: 'stored', next_cursor: null })
    replies[1]!.resolve({ sessions: [untitled], scope: 'live' })
    await stale
    expect(store.row(untitled.session_id)?.title).toBe('Recap last session')

    const fresh = store.refresh()
    replies[2]!.resolve({ sessions: [{ ...untitled, title: 'Renamed elsewhere' }], scope: 'stored', next_cursor: null })
    replies[3]!.resolve({ sessions: [], scope: 'live' })
    await fresh
    expect(store.row(untitled.session_id)?.title).toBe('Renamed elsewhere')
    store.dispose()
  })

  it('merges live state into remote search results and excludes hidden rows', async () => {
    const client = fakeClient()
    const store = createSessionsStore({ client, attachedIds: () => [], pollMs: 0 })
    client.setLiveRows([{ ...liveFixture.sessions[0]!, running: true }])
    await store.refresh()
    expect((await store.search('fixture')).find(row => row.session_id === 'fixture-session-1')?.running).toBe(true)
    store.hide('fixture-session-1')
    expect((await store.search('fixture')).some(row => row.session_id === 'fixture-session-1')).toBe(false)
    store.dispose()
  })

  it('keeps its state when event and readiness refreshes fail', async () => {
    const client = fakeClient()
    const store = createSessionsStore({ client, attachedIds: () => [], pollMs: 0 })
    await store.refresh()
    const request = vi.spyOn(client, 'request').mockRejectedValue(new DisconnectedError())
    client.emitChanged()
    client.emitReady()
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(4))
    expect(store.rows().map(row => row.session_id)).toContain('fixture-session-1')
    request.mockRestore()
    store.dispose()
  })

  it('reports background programming errors', async () => {
    const client = fakeClient()
    const store = createSessionsStore({ client, attachedIds: () => [], pollMs: 0 })
    const error = new TypeError('unexpected session shape')
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(client, 'request').mockRejectedValue(error)

    client.emitChanged()

    await vi.waitFor(() => expect(report).toHaveBeenCalledWith('Could not refresh sessions', error))
    report.mockRestore()
    store.dispose()
  })

  it('preserves remote search order without injecting live-only rows', async () => {
    const liveOnly = { ...liveFixture.sessions[2]!, session_id: 'live-only', id: 'live-only', title: 'Does not match' }
    const liveRows = [{ ...liveFixture.sessions[0]!, running: true }, liveOnly]
    const remoteRows = [storedFixture.sessions[1]!, storedFixture.sessions[0]!]
    const client: GatewayClientLike = {
      status: 'ready',
      request: async (method, params) => {
        const list = params as { scope?: 'stored' | 'live'; query?: string | null }
        if (method === 'session.list' && list.scope === 'stored') {
          return { sessions: list.query ? remoteRows : storedFixture.sessions, scope: 'stored', next_cursor: null } as never
        }
        return { sessions: liveRows, scope: 'live' } as never
      },
      onEvent: () => () => undefined,
      onStatus: () => () => undefined,
      onReady: () => () => undefined,
    }
    const store = createSessionsStore({ client, attachedIds: () => [], pollMs: 0 })
    await store.refresh()
    const results = await store.search('needle')
    expect(results.map(row => row.session_id)).toEqual(['fixture-session-2', 'fixture-session-1'])
    expect(results[1]?.running).toBe(true)
    store.dispose()
  })

  it('moves threads idle past a week into the archive as the minute clock advances', async () => {
    vi.useFakeTimers()
    let nowMs = 1_795_960_000_000
    const store = createSessionsStore({ client: fakeClient(), attachedIds: () => [], storage: memoryStorage(new Map()), now: () => nowMs })
    await store.refresh()
    expect(store.archive()).toEqual([])
    const groups = store.groups()
    nowMs += 60_000
    await vi.advanceTimersByTimeAsync(60_000)
    expect(store.groups()).toBe(groups)

    nowMs = (1_795_898_779.508982 + 7 * 24 * 60 * 60) * 1000 + 60_000
    await vi.advanceTimersByTimeAsync(60_000)

    expect(store.now()).toBe(nowMs)
    expect(ids(store.archive())).toEqual(['fixture-session-3', 'fixture-session-4', 'fixture-session-5'])
    expect(groupedIds(store)).toEqual(['fixture-session-1', 'fixture-session-2'])
    store.dispose()
    vi.useRealTimers()
  })

  it('keeps a thread archived here, across reloads, until a listing after the archive shows it again', async () => {
    const values = new Map<string, string>()
    let nowMs = 1_795_960_000_000
    const client = fakeClient()
    const store = createSessionsStore({ client, attachedIds: () => [], storage: memoryStorage(values), now: () => nowMs })
    await store.refresh()

    store.markArchived('fixture-session-1')
    expect(store.isArchived('fixture-session-1')).toBe(true)
    expect(ids(store.archive())).toEqual(['fixture-session-1'])
    expect(groupedIds(store)).not.toContain('fixture-session-1')
    await store.refresh()
    expect(store.isArchived('fixture-session-1')).toBe(true)

    nowMs += 1000
    store.settleArchived('fixture-session-1')
    client.setStoredRows(storedFixture.sessions.slice(1))
    client.setLiveRows(liveFixture.sessions.slice(1))
    nowMs += 1000
    await store.refresh()
    expect(ids(store.archive())).toEqual(['fixture-session-1'])
    expect(store.row('fixture-session-1')?.title).toBe(storedFixture.sessions[0]!.title)

    const reloaded = createSessionsStore({ client, attachedIds: () => [], storage: memoryStorage(values), now: () => nowMs })
    await reloaded.refresh()
    expect(ids(reloaded.archive())).toEqual(['fixture-session-1'])

    store.unmarkArchived('fixture-session-1')
    expect(store.isArchived('fixture-session-1')).toBe(false)
    expect(groupedIds(store)).toContain('fixture-session-1')

    client.setStoredRows(storedFixture.sessions)
    client.setLiveRows(liveFixture.sessions)
    nowMs += 1000
    await reloaded.refresh()
    expect(reloaded.isArchived('fixture-session-1')).toBe(false)
    expect(groupedIds(reloaded)).toContain('fixture-session-1')
    store.dispose()
    reloaded.dispose()
  })
})
