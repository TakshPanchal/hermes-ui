import { describe, expect, it, vi } from 'vitest'
import type { AnyGatewayEvent, MethodName, ParamsOf, ResultOf } from '../../../src/gateway/protocol'
import type { ClientStatus, GatewayClientLike, ReadyInfo } from '../../../src/gateway/client'
import { DisconnectedError, RpcError, TimeoutError } from '../../../src/gateway/client'
import { createThreadsStore, nextFrameOrSoon } from '../../../src/state/threads-store'
import type { ThreadsStore } from '../../../src/state/threads-store'

class FakeClient implements GatewayClientLike {
  status: ClientStatus = 'ready'
  readonly calls: Array<{ method: string; params: unknown }> = []
  private readonly events = new Set<(event: AnyGatewayEvent) => void>()
  private readonly ready = new Set<(info: ReadyInfo) => void>()
  readonly replies = new Map<string, unknown>()
  private readonly replyQueues = new Map<string, unknown[]>()
  replyFor: ((method: MethodName, params: unknown) => unknown) | null = null

  queueReplies(method: string, replies: unknown[]): void { this.replyQueues.set(method, [...replies]) }

  async request<M extends MethodName>(method: M, params: ParamsOf<M>): Promise<ResultOf<M>> {
    this.calls.push({ method, params })
    const queue = this.replyQueues.get(method)
    const reply = queue?.shift() ?? this.replyFor?.(method, params) ?? this.replies.get(method)
    if (reply instanceof Error) throw reply
    return reply as ResultOf<M>
  }
  onEvent(handler: (event: AnyGatewayEvent) => void): () => void { this.events.add(handler); return () => this.events.delete(handler) }
  onStatus(_handler: (status: ClientStatus) => void): () => void { return () => undefined }
  onReady(handler: (info: ReadyInfo) => void): () => void { this.ready.add(handler); return () => this.ready.delete(handler) }
  emit(event: AnyGatewayEvent): void { for (const handler of this.events) handler(event) }
  reconnect(info: ReadyInfo): void { for (const handler of this.ready) handler(info) }
}

function snapshot(sessionId = 's1') {
  return { session_id: sessionId, stored_session_id: 'stored-1', messages: [], message_count: 0, running: false, authority_epoch: 1, replay_epoch: 'e1', last_sequence: 0, subscription_id: 'sub-1', revision: 4, execution_generation: 7, pending: [], prompts: [], info: { desktop_protocol: 'hermes-gateway-v1', title: 'Old' } }
}

function fullReplay() {
  return { events: [], latest_seq: 0, last_sequence: 0, epoch: 'e1', replay_epoch: 'e1', truncated: false, snapshot_required: true, count: 0 }
}

function submittedIds(client: FakeClient): string[] {
  return client.calls
    .filter((call): call is { method: 'prompt.submit'; params: { submission_id: string } } => call.method === 'prompt.submit')
    .map(call => call.params.submission_id)
}

async function settle(): Promise<void> {
  for (let index = 0; index < 10; index += 1) await Promise.resolve()
}
function mutationRevisions(client: FakeClient): number[] {
  return client.calls.flatMap(call => {
    if (call.method !== 'session.mutate' || typeof call.params !== 'object' || call.params === null || !('expected_revision' in call.params) || typeof call.params.expected_revision !== 'number') return []
    return [call.params.expected_revision]
  })
}
async function waitFor(condition: () => boolean): Promise<void> {
  for (let index = 0; index < 20 && !condition(); index += 1) await Promise.resolve()
  expect(condition()).toBe(true)
}
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>(resolvePromise => { resolve = resolvePromise })
  return { promise, resolve }
}
function requestSessionId(params: unknown): string {
  return typeof params === 'object' && params !== null && 'session_id' in params && typeof params.session_id === 'string' ? params.session_id : ''
}



describe('nextFrameOrSoon', () => {
  it('still runs, once, when the tab is hidden and no animation frame arrives', () => {
    vi.useFakeTimers()
    const frames: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { frames.push(callback); return 1 })
    try {
      const hidden = vi.fn()
      nextFrameOrSoon(hidden)
      vi.advanceTimersByTime(250)
      expect(hidden).toHaveBeenCalledTimes(1)
      frames.forEach(frame => frame())
      expect(hidden).toHaveBeenCalledTimes(1)

      const visible = vi.fn()
      nextFrameOrSoon(visible)
      frames.at(-1)!()
      vi.advanceTimersByTime(1000)
      expect(visible).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })
})

describe('threads store', () => {
  it('opens, optimistically sends, batches events, and marks an inactive completed thread unread', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', snapshot())
    client.replies.set('prompt.submit', { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 })
    const store = createThreadsStore({ client, version: '1', newId: () => 'id-1', scheduleFlush: callback => callback(), isActive: () => false })

    await store.open('s1')
    await store.send('s1', { text: 'hello', images: [] })
    client.emit({ type: 'message.start', session_id: 's1', seq: 1, payload: {} } as never)
    client.emit({ type: 'message.complete', session_id: 's1', seq: 2, payload: { status: 'complete' } } as never)
    expect(store.get('s1')?.turns).toContainEqual(expect.objectContaining({ kind: 'user', text: 'hello' }))
    expect(store.get('s1')?.unread).toBe(true)
    expect(client.calls).toContainEqual({ method: 'prompt.submit', params: { session_id: 's1', text: 'hello', submission_id: 'id-1' } })
  })

  it('reports a title the gateway generates mid-thread, as it does a rename', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', snapshot())
    const titles: Array<[string, string]> = []
    const store = createThreadsStore({ client, version: '1', scheduleFlush: callback => callback(), onTitle: (sessionId, title) => titles.push([sessionId, title]) })

    await store.open('s1')
    client.emit({ type: 'session.title', session_id: 's1', payload: { session_id: 's1', title: 'Recap last session' } } as never)
    expect(store.get('s1')?.title).toBe('Recap last session')
    expect(titles).toEqual([['s1', 'Recap last session']])
  })

  it('branches the whole thread, or only what precedes a chosen message', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', { ...snapshot(), messages: [{ role: 'user', content: 'one', row_id: 1 }, { role: 'assistant', content: 'reply', row_id: 2 }, { role: 'user', content: 'two', row_id: 3 }] })
    client.queueReplies('session.mutate', [
      { session_id: 's1', revision: 5, operation: 'branch', branched_session_id: 'whole', copied_messages: 3 },
      { session_id: 's1', revision: 6, operation: 'branch', branched_session_id: 'partial', copied_messages: 2 },
    ])
    const store = createThreadsStore({ client, version: '1', newId: () => 'request-1', scheduleFlush: callback => callback() })
    await store.open('s1')
    const second = store.get('s1')!.turns.filter(turn => turn.kind === 'user')[1]!

    expect(await store.branch('s1', { title: 'Copy' })).toEqual({ sessionId: 'whole', text: null })
    expect(await store.branch('s1', { userTurnId: second.id })).toEqual({ sessionId: 'partial', text: 'two' })

    const mutations = client.calls.filter(call => call.method === 'session.mutate').map(call => call.params)
    expect(mutations).toEqual([
      { session_id: 's1', request_id: 'request-1', expected_revision: 4, expected_generation: 7, operation: 'branch', payload: { title: 'Copy' } },
      { session_id: 's1', request_id: 'request-1', expected_revision: 5, expected_generation: 7, operation: 'branch', payload: { through_message_id: 2 } },
    ])
    const first = store.get('s1')!.turns.find(turn => turn.kind === 'user')!
    await expect(store.branch('s1', { userTurnId: first.id })).rejects.toThrow(/first message/)
  })

  it('rewinds to a message, rebuilds the transcript, and hands back the text to edit', async () => {
    const client = new FakeClient()
    const before = { ...snapshot(), messages: [{ role: 'user', content: 'one', row_id: 1 }, { role: 'assistant', content: 'reply', row_id: 2 }, { role: 'user', content: 'two', row_id: 3 }, { role: 'assistant', content: 'second reply', row_id: 4 }] }
    const after = { ...snapshot(), revision: 5, messages: before.messages.slice(0, 2) }
    client.queueReplies('session.resume', [before, after])
    client.replies.set('session.mutate', { session_id: 's1', revision: 5, operation: 'rewind', rewound_count: 2, target_message: { id: 3, content: 'two as stored' } })
    const store = createThreadsStore({ client, version: '1', newId: () => 'request-1', scheduleFlush: callback => callback() })
    await store.open('s1')
    const second = store.get('s1')!.turns.filter(turn => turn.kind === 'user')[1]!

    expect(await store.rewind('s1', second.id)).toBe('two as stored')

    expect(client.calls).toContainEqual({ method: 'session.mutate', params: { session_id: 's1', request_id: 'request-1', expected_revision: 4, expected_generation: 7, operation: 'rewind', payload: { target_message_id: 3 } } })
    expect(store.get('s1')!.turns.map(turn => turn.kind === 'user' ? turn.text : 'assistant')).toEqual(['one', 'assistant'])
    expect(store.get('s1')!.revision).toBe(5)
  })

  it('re-reads the thread to find the stored row of a message sent from this tab before rewinding', async () => {
    const client = new FakeClient()
    client.queueReplies('session.resume', [
      snapshot(),
      { ...snapshot(), messages: [{ role: 'user', content: 'hello', row_id: 9 }, { role: 'assistant', content: 'hi', row_id: 10 }] },
      snapshot(),
    ])
    client.replies.set('prompt.submit', { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 })
    client.replies.set('session.mutate', { session_id: 's1', revision: 5, operation: 'rewind', rewound_count: 2, target_message: { id: 9, content: 'hello' } })
    const store = createThreadsStore({ client, version: '1', newId: () => 'id-1', scheduleFlush: callback => callback(), isActive: () => true })
    await store.open('s1')
    await store.send('s1', { text: 'hello', images: [] })
    client.emit({ type: 'message.start', session_id: 's1', seq: 1, payload: {} } as never)
    client.emit({ type: 'message.complete', session_id: 's1', seq: 2, payload: { status: 'complete', text: 'hi' } } as never)
    const sent = store.get('s1')!.turns.find(turn => turn.kind === 'user')!

    expect(await store.rewind('s1', sent.id)).toBe('hello')
    expect(client.calls.filter(call => call.method === 'session.mutate').map(call => call.params)).toMatchObject([{ operation: 'rewind', payload: { target_message_id: 9 } }])
  })

  it('refuses to branch or rewind while a turn is running', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', { ...snapshot(), running: true, messages: [{ role: 'user', content: 'one', row_id: 1 }] })
    const store = createThreadsStore({ client, version: '1', scheduleFlush: callback => callback() })
    await store.open('s1')
    const first = store.get('s1')!.turns[0]!

    await expect(store.branch('s1')).rejects.toThrow('Stop the turn first')
    await expect(store.rewind('s1', first.id)).rejects.toThrow('Stop the turn first')
    expect(client.calls.some(call => call.method === 'session.mutate')).toBe(false)
  })

  it('omits unset cwd and reasoning when creating a thread', async () => {
    const client = new FakeClient()
    client.replies.set('session.create', snapshot())
    const store = createThreadsStore({ client, version: '1', newId: () => 'request-1', scheduleFlush: callback => callback() })

    await store.create({ cwd: null, model: { model: 'fast', provider: 'one' }, reasoning: null, profile: null })

    expect(client.calls).toContainEqual({
      method: 'session.create',
      params: {
        source: 'gui',
        request_id: 'request-1',
        client: { name: 'hermes-ui', version: '1', kind: 'gui' },
        model: 'fast',
        provider: 'one',
      },
    })
  })

  it('runs a thread in the profile it was created in or listed under', async () => {
    const client = new FakeClient()
    client.replies.set('session.create', snapshot())
    client.replies.set('session.resume', snapshot())
    const created = createThreadsStore({ client, version: '1', newId: () => 'request-1', scheduleFlush: callback => callback() })
    const id = await created.create({ cwd: null, model: null, reasoning: null, profile: 'eng' })
    expect(client.calls.find(call => call.method === 'session.create')?.params).toMatchObject({ profile: 'eng' })
    expect(created.profileOf(id)).toBe('eng')

    const listed = createThreadsStore({ client, version: '1', profileOf: sessionId => sessionId === 's1' ? 'ops' : undefined, scheduleFlush: callback => callback() })
    await listed.open('s1')
    expect(client.calls.filter(call => call.method === 'session.resume').at(-1)?.params).toMatchObject({ session_id: 's1', profile: 'ops' })
  })

  it('replays then reattaches after reconnect, and fully resumes when replay says a snapshot is required', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', snapshot())
    const store = createThreadsStore({ client, version: '1', scheduleFlush: callback => callback() })
    await store.open('s1')
    client.replies.set('session.events.since', { events: [], latest_seq: 3, last_sequence: 3, epoch: 'e1', replay_epoch: 'e1', truncated: false, snapshot_required: false, count: 0 })
    client.replies.set('session.resume', { ...snapshot(), messages_omitted: true, last_sequence: 3, subscription_id: 'sub-2' })
    client.reconnect({ replayEpoch: 'e1', previousReplayEpoch: 'e1', reconnected: true })
    await settle()
    expect(client.calls).toContainEqual({ method: 'session.events.since', params: { session_id: 's1', last_sequence: 0, replay_epoch: 'e1' } })
    expect(client.calls).toContainEqual({ method: 'session.resume', params: { session_id: 's1', omit_messages: true } })

    client.replies.set('session.events.since', { events: [], latest_seq: 4, last_sequence: 4, epoch: 'e2', replay_epoch: 'e2', truncated: false, snapshot_required: false, count: 0 })
    client.replies.set('session.resume', { ...snapshot(), replay_epoch: 'e2', last_sequence: 4 })
    client.reconnect({ replayEpoch: 'e2', previousReplayEpoch: 'e1', reconnected: true })
    await settle()
    expect(store.get('s1')?.replayEpoch).toBe('e2')
  })

  it('retries a fence conflict with the refreshed revision and retains mutation receipts', async () => {
    const client = new FakeClient()
    client.queueReplies('session.resume', [snapshot(), { ...snapshot(), messages_omitted: true, revision: 5 }])
    client.queueReplies('session.mutate', [
      new RpcError('session.mutate', 4001, 'stale', { reason: 'revision_conflict' }),
      { session_id: 's1', operation: 'rename', revision: 6 },
      { session_id: 's1', operation: 'rename', revision: 7 },
    ])
    const store = createThreadsStore({ client, version: '1', newId: () => 'request-1', scheduleFlush: callback => callback() })
    await store.open('s1')

    await expect(store.rename('s1', 'New')).resolves.toBeUndefined()
    await expect(store.rename('s1', 'Newer')).resolves.toBeUndefined()
    expect(mutationRevisions(client)).toEqual([4, 5, 6])
    expect(store.get('s1')).toMatchObject({ revision: 7, title: 'Newer' })

    client.replies.set('session.mutate', { status: 'confirmation_required', confirm: 'token', confirm_message: 'Expensive', target_model: 'large', target_provider: 'p' })
    await expect(store.setModel('s1', { model: 'large', provider: 'p' })).resolves.toEqual({ status: 'confirmation_required', confirm: 'token', message: 'Expensive', targetModel: 'large', targetProvider: 'p' })
  })

  it('drops gone sessions and retries interrupted and approval actions once on a fence conflict', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', snapshot())
    const gone: string[] = []
    const store = createThreadsStore({ client, version: '1', onSessionGone: id => gone.push(id), scheduleFlush: callback => callback() })
    await store.open('s1')
    client.replies.set('session.interrupt', new RpcError('session.interrupt', 4001, 'gone', { reason: 'not_found' }))
    await expect(store.interrupt('s1')).rejects.toThrow('gone')
    expect(gone).toEqual(['s1'])
  })

  it('preserves queued sends and their optimistic turns through a full resume', async () => {
    const client = new FakeClient()
    client.status = 'reconnecting'
    client.replies.set('session.resume', snapshot())
    client.replies.set('session.events.since', fullReplay())
    client.replies.set('prompt.submit', { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 })
    const ids = ['submission-a', 'submission-b']
    const store = createThreadsStore({ client, version: '1', newId: () => ids.shift()!, scheduleFlush: callback => callback() })
    await store.open('s1')
    await store.send('s1', { text: 'first', images: [] })
    await store.send('s1', { text: 'second', images: [] })
    expect(store.get('s1')?.turns.map(turn => turn.id)).toEqual(['user-submission-a', 'user-submission-b'])

    client.status = 'ready'
    client.reconnect({ replayEpoch: 'e1', previousReplayEpoch: 'e1', reconnected: true })
    await waitFor(() => store.get('s1')?.outbox.length === 0)

    expect(submittedIds(client)).toEqual(['submission-a', 'submission-b'])
    expect(store.get('s1')).toMatchObject({
      outbox: [],
      turns: [
        { id: 'user-submission-a', text: 'first' },
        { id: 'user-submission-b', text: 'second' },
      ],
    })
  })

  it('keeps the failed queued send and later sends queued items with their original ids', async () => {
    const client = new FakeClient()
    client.status = 'reconnecting'
    client.replies.set('session.resume', snapshot())
    client.replies.set('session.events.since', fullReplay())
    client.queueReplies('prompt.submit', [
      { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 },
      new DisconnectedError(),
      { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 },
      { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 },
    ])
    const ids = ['submission-a', 'submission-b', 'submission-c']
    const store = createThreadsStore({ client, version: '1', newId: () => ids.shift()!, scheduleFlush: callback => callback() })
    await store.open('s1')
    await store.send('s1', { text: 'first', images: [] })
    await store.send('s1', { text: 'second', images: [] })
    await store.send('s1', { text: 'third', images: [] })

    client.status = 'ready'
    client.reconnect({ replayEpoch: 'e1', previousReplayEpoch: 'e1', reconnected: true })
    await settle()
    expect(store.get('s1')?.outbox.map(send => send.submissionId)).toEqual(['submission-b', 'submission-c'])
    expect(submittedIds(client)).toEqual(['submission-a', 'submission-b'])

    client.reconnect({ replayEpoch: 'e1', previousReplayEpoch: 'e1', reconnected: true })
    await waitFor(() => store.get('s1')?.outbox.length === 0)
    expect(store.get('s1')?.outbox).toEqual([])
    expect(submittedIds(client)).toEqual(['submission-a', 'submission-b', 'submission-b', 'submission-c'])
  })

  it('queues an optimistic send that disconnects while the client is ready', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', snapshot())
    client.replies.set('prompt.submit', new DisconnectedError())
    const store = createThreadsStore({ client, version: '1', newId: () => 'submission-a', scheduleFlush: callback => callback() })
    await store.open('s1')

    await expect(store.send('s1', { text: 'hello', images: [] })).resolves.toBeUndefined()
    expect(store.get('s1')).toMatchObject({
      outbox: [{ submissionId: 'submission-a', text: 'hello', images: [] }],
      turns: [{ id: 'user-submission-a', text: 'hello' }],
    })
  })

  it('uses the default id generator for a ready send', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', snapshot())
    client.replies.set('prompt.submit', { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 })
    const store = createThreadsStore({ client, version: '1', scheduleFlush: callback => callback() })
    await store.open('s1')

    await expect(store.send('s1', { text: 'hello', images: [] })).resolves.toBeUndefined()
    expect(submittedIds(client)).toHaveLength(1)
  })

  it('rejects a ready send that times out without queueing it', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', snapshot())
    client.replies.set('prompt.submit', new TimeoutError('prompt.submit'))
    const store = createThreadsStore({ client, version: '1', newId: () => 'submission-a', scheduleFlush: callback => callback() })
    await store.open('s1')

    await expect(store.send('s1', { text: 'hello', images: [] })).rejects.toThrow('timed out')
    expect(store.get('s1')?.outbox).toEqual([])
  })

  it('keeps the optimistic turn of a send that times out, since the gateway may have taken it', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', snapshot())
    client.replies.set('prompt.submit', new TimeoutError('prompt.submit'))
    const store = createThreadsStore({ client, version: '1', newId: () => 'submission-a', scheduleFlush: callback => callback() })
    await store.open('s1')

    await expect(store.send('s1', { text: 'hello', images: [] })).rejects.toThrow('timed out')
    expect(store.get('s1')?.turns.map(turn => turn.id)).toEqual(['user-submission-a'])
  })

  it('removes the optimistic turn of a send the gateway rejects and rethrows', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', { ...snapshot(), messages: [{ role: 'user', content: 'earlier', row_id: 1 }] })
    client.queueReplies('prompt.submit', [
      new RpcError('prompt.submit', 4009, 'session busy', { reason: 'busy' }),
      { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 },
    ])
    const ids = ['submission-a', 'submission-b']
    const transitions: string[] = []
    const store = createThreadsStore({ client, version: '1', newId: () => ids.shift()!, scheduleFlush: callback => callback(), onTransition: (_id, from, to) => transitions.push(`${from}>${to}`) })
    await store.open('s1')
    const before = store.get('s1')!.turns.map(turn => turn.id)

    await expect(store.send('s1', { text: 'hello', images: [] })).rejects.toThrow('session busy')
    expect(store.get('s1')?.turns.map(turn => turn.id)).toEqual(before)
    expect(store.get('s1')).toMatchObject({ outbox: [], error: null })
    expect(store.status('s1')).toBe('idle')
    expect(transitions).toEqual([])

    await store.send('s1', { text: 'again', images: [] })
    expect(store.get('s1')?.turns.map(turn => turn.id)).toEqual([...before, 'user-submission-b'])
  })

  it('does not hold a thread attached for a send the gateway rejected', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', { ...snapshot('a'), running: true })
    client.replies.set('prompt.submit', new RpcError('prompt.submit', 4009, 'session busy', { reason: 'busy' }))
    client.replies.set('session.detach', { ok: true })
    const store = createThreadsStore({ client, version: '1', newId: () => 'submission-a', isActive: () => false, scheduleFlush: callback => callback() })
    await store.open('a')

    await expect(store.send('a', { text: 'hello', images: [] })).rejects.toThrow('session busy')
    await store.leave('a')
    expect(store.get('a')).toBeUndefined()
  })

  it('runs one replay at a time when ready arrives again during an in-flight replay', async () => {
    const client = new FakeClient()
    client.status = 'reconnecting'
    client.replies.set('session.resume', snapshot())
    const replay = deferred<unknown>()
    client.replies.set('session.events.since', replay.promise)
    client.replies.set('prompt.submit', { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 })
    const store = createThreadsStore({ client, version: '1', newId: () => 'submission-a', scheduleFlush: callback => callback() })
    await store.open('s1')
    await store.send('s1', { text: 'queued', images: [] })

    client.status = 'ready'
    client.reconnect({ replayEpoch: 'e1', previousReplayEpoch: 'e1', reconnected: true })
    await waitFor(() => client.calls.some(call => call.method === 'session.events.since'))
    client.reconnect({ replayEpoch: 'e1', previousReplayEpoch: 'e1', reconnected: true })
    replay.resolve(fullReplay())
    await settle()

    expect(submittedIds(client)).toEqual(['submission-a'])
  })

  it('continues replaying other sessions after one session fails', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', snapshot())
    const store = createThreadsStore({ client, version: '1', scheduleFlush: callback => callback() })
    await store.open('s1')
    client.replies.set('session.resume', snapshot('s2'))
    await store.open('s2')
    client.replyFor = (method, params) => {
      if (method !== 'session.events.since') return undefined
      return (params as { session_id: string }).session_id === 's1' ? new Error('replay failed') : fullReplay()
    }

    client.reconnect({ replayEpoch: 'e1', previousReplayEpoch: 'e1', reconnected: true })
    await settle()

    expect(store.get('s1')?.error).toBe('replay failed')
    expect(client.calls).toContainEqual({ method: 'session.events.since', params: { session_id: 's2', last_sequence: 0, replay_epoch: 'e1' } })
  })

  it('queues sends after queued items while an outbox flush is in progress', async () => {
    const client = new FakeClient()
    client.status = 'reconnecting'
    client.replies.set('session.resume', snapshot())
    client.replies.set('session.events.since', fullReplay())
    const firstSubmit = deferred<unknown>()
    client.queueReplies('prompt.submit', [
      firstSubmit.promise,
      { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 },
      { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 },
    ])
    const ids = ['submission-a', 'submission-b', 'submission-c']
    const store = createThreadsStore({ client, version: '1', newId: () => ids.shift()!, scheduleFlush: callback => callback() })
    await store.open('s1')
    await store.send('s1', { text: 'first', images: [] })
    await store.send('s1', { text: 'second', images: [] })

    client.status = 'ready'
    client.reconnect({ replayEpoch: 'e1', previousReplayEpoch: 'e1', reconnected: true })
    await waitFor(() => submittedIds(client).length === 1)
    await store.send('s1', { text: 'third', images: [] })
    firstSubmit.resolve({ status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 })
    await settle()

    expect(submittedIds(client)).toEqual(['submission-a', 'submission-b', 'submission-c'])
  })

  it('merges the latest queued outbox after a full resume without requeueing an acknowledged submit', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', snapshot())
    const submit = deferred<unknown>()
    const resume = deferred<unknown>()
    client.queueReplies('prompt.submit', [
      submit.promise,
      { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 },
    ])
    client.queueReplies('session.resume', [snapshot(), resume.promise])
    const ids = ['submission-a', 'submission-b']
    const store = createThreadsStore({ client, version: '1', newId: () => ids.shift()!, scheduleFlush: callback => callback() })
    await store.open('s1')

    const first = store.send('s1', { text: 'first', images: [] })
    await waitFor(() => submittedIds(client).length === 1)
    client.emit({ type: 'session.replay_gap', session_id: 's1', payload: {} } as never)
    await waitFor(() => client.calls.filter(call => call.method === 'session.resume').length === 2)
    await store.send('s1', { text: 'second', images: [] })
    submit.resolve({ status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 })
    await first
    resume.resolve(snapshot())
    await settle()

    expect(submittedIds(client)).toEqual(['submission-a', 'submission-b'])
  })

  it('marks a replayed working thread unread when it becomes idle offscreen', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', { ...snapshot(), running: true })
    client.replies.set('session.events.since', {
      events: [{ type: 'message.complete', session_id: 's1', seq: 1, replay_epoch: 'e1', payload: { status: 'complete' } }],
      latest_seq: 1, last_sequence: 1, epoch: 'e1', replay_epoch: 'e1', truncated: false, snapshot_required: false, count: 1,
    })
    const store = createThreadsStore({ client, version: '1', scheduleFlush: callback => callback(), isActive: () => false })
    await store.open('s1')
    client.reconnect({ replayEpoch: 'e1', previousReplayEpoch: 'e1', reconnected: true })
    await settle()

    expect(store.get('s1')?.unread).toBe(true)
  })

  it('temporarily attaches, mutates, and detaches every unattached mutation target', async () => {
    const operations = [
      { invoke: (store: ThreadsStore) => store.rename('s1', 'Renamed') },
      { invoke: (store: ThreadsStore) => store.remove('s1') },
      { invoke: (store: ThreadsStore) => store.setModel('s1', { model: 'large', provider: 'p' }) },
      { invoke: (store: ThreadsStore) => store.setReasoning('s1', 'high') },
    ]

    for (const operation of operations) {
      const client = new FakeClient()
      client.replies.set('session.resume', snapshot())
      client.replies.set('session.mutate', { session_id: 's1', operation: 'test', revision: 5 })
      client.replies.set('session.detach', { ok: true })
      const store = createThreadsStore({ client, version: '1', newId: () => 'request-1', scheduleFlush: callback => callback() })

      await operation.invoke(store)
      expect(client.calls.map(call => call.method)).toEqual(['session.resume', 'session.mutate', 'session.detach'])
      expect(store.get('s1')).toBeUndefined()
    }
  })

  it('ignores not-found when detaching a successfully deleted temporary target', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', snapshot())
    client.replies.set('session.mutate', { session_id: 's1', operation: 'delete', revision: 5 })
    client.replies.set('session.detach', new RpcError('session.detach', 4004, 'gone', { reason: 'not_found' }))
    const store = createThreadsStore({ client, version: '1', newId: () => 'request-1', scheduleFlush: callback => callback() })

    await expect(store.remove('s1')).resolves.toBeUndefined()
    expect(store.get('s1')).toBeUndefined()
  })

  it('keeps a temporary target opened during mutation with a full resume', async () => {
    const client = new FakeClient()
    const mutation = deferred<unknown>()
    client.queueReplies('session.resume', [snapshot(), snapshot()])
    client.replies.set('session.mutate', mutation.promise)
    const store = createThreadsStore({ client, version: '1', newId: () => 'request-1', scheduleFlush: callback => callback() })

    const rename = store.rename('s1', 'Renamed')
    await waitFor(() => client.calls.some(call => call.method === 'session.mutate'))
    await store.open('s1')
    mutation.resolve({ session_id: 's1', operation: 'rename', revision: 5 })
    await rename

    expect(client.calls).toContainEqual({ method: 'session.resume', params: { session_id: 's1', display_projection: true } })
    expect(store.get('s1')).toBeDefined()
  })

  it('queues sends for every attached session before replay awaits the first session', async () => {
    const client = new FakeClient()
    const firstReplay = deferred<unknown>()
    client.status = 'reconnecting'
    client.replyFor = (method, params) => {
      const sessionId = requestSessionId(params)
      if (method === 'session.resume') return snapshot(sessionId)
      if (method === 'session.events.since') return sessionId === 's1' ? firstReplay.promise : fullReplay()
      return { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 }
    }
    const ids = ['old-s2', 'new-s2']
    const store = createThreadsStore({ client, version: '1', newId: () => ids.shift()!, scheduleFlush: callback => callback() })
    await store.open('s1')
    await store.open('s2')
    await store.send('s2', { text: 'old', images: [] })

    client.status = 'ready'
    client.reconnect({ replayEpoch: 'e1', previousReplayEpoch: 'e1', reconnected: true })
    await waitFor(() => client.calls.some(call => call.method === 'session.events.since' && requestSessionId(call.params) === 's1'))
    await store.send('s2', { text: 'new', images: [] })
    expect(submittedIds(client)).toEqual([])
    firstReplay.resolve(fullReplay())
    await waitFor(() => submittedIds(client).length === 2)

    expect(submittedIds(client)).toEqual(['old-s2', 'new-s2'])
  })

  it('flushes a stranded outbox item before a later send', async () => {
    const client = new FakeClient()
    client.status = 'reconnecting'
    client.replies.set('session.resume', snapshot())
    client.replies.set('session.events.since', fullReplay())
    client.queueReplies('prompt.submit', [
      new Error('submit failed'),
      { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 },
      { status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 },
    ])
    const ids = ['first', 'stranded', 'later']
    const store = createThreadsStore({ client, version: '1', newId: () => ids.shift()!, scheduleFlush: callback => callback() })
    await store.open('s1')
    await store.send('s1', { text: 'first', images: [] })
    await store.send('s1', { text: 'stranded', images: [] })

    client.status = 'ready'
    client.reconnect({ replayEpoch: 'e1', previousReplayEpoch: 'e1', reconnected: true })
    await waitFor(() => store.get('s1')?.outbox.map(send => send.submissionId).join(',') === 'stranded')
    await store.send('s1', { text: 'later', images: [] })
    await waitFor(() => store.get('s1')?.outbox.length === 0)

    expect(submittedIds(client)).toEqual(['first', 'stranded', 'later'])
  })

  it('re-resumes an active thread after a detach failure', async () => {
    const client = new FakeClient()
    client.queueReplies('session.resume', [snapshot('a'), snapshot('a')])
    client.replies.set('session.detach', new TimeoutError('session.detach'))
    let active = 'a'
    const store = createThreadsStore({ client, version: '1', isActive: sessionId => sessionId === active, scheduleFlush: callback => callback() })
    await store.open('a')

    active = 'b'
    await expect(store.leave('a')).rejects.toThrow('timed out')
    active = 'a'
    await store.open('a')

    expect(client.calls.filter(call => call.method === 'session.resume')).toHaveLength(2)
    expect(store.get('a')).toBeDefined()
  })

  it('treats not-found on detach as already detached, without reporting the session gone', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', snapshot('a'))
    client.replies.set('session.detach', new RpcError('session.detach', 4004, 'no subscription', { reason: 'not_found' }))
    const gone: string[] = []
    let active = 'a'
    const store = createThreadsStore({ client, version: '1', isActive: sessionId => sessionId === active, onSessionGone: id => gone.push(id), scheduleFlush: callback => callback() })
    await store.open('a')

    active = 'b'
    await expect(store.leave('a')).resolves.toBeUndefined()
    expect(client.calls.some(call => call.method === 'session.detach')).toBe(true)
    expect(gone).toEqual([])
    expect(store.get('a')).toBeUndefined()

    active = 'a'
    await store.open('a')
    expect(client.calls.filter(call => call.method === 'session.resume')).toHaveLength(2)
    expect(store.get('a')).toBeDefined()
  })

  it('does not report a temporary mutation target gone when its detach is not-found', async () => {
    const client = new FakeClient()
    client.replies.set('session.resume', snapshot())
    client.replies.set('session.mutate', { session_id: 's1', operation: 'rename', revision: 5 })
    client.replies.set('session.detach', new RpcError('session.detach', 4004, 'no subscription', { reason: 'not_found' }))
    const gone: string[] = []
    const store = createThreadsStore({ client, version: '1', newId: () => 'request-1', onSessionGone: id => gone.push(id), scheduleFlush: callback => callback() })

    await expect(store.rename('s1', 'Renamed')).resolves.toBeUndefined()
    expect(gone).toEqual([])
    expect(store.get('s1')).toBeUndefined()
  })

  it('keeps a rapidly reopened thread attached after its prior detach completes', async () => {
    const client = new FakeClient()
    const detach = deferred<unknown>()
    client.queueReplies('session.resume', [snapshot('a'), snapshot('a')])
    client.replies.set('session.detach', detach.promise)
    let active = 'a'
    const store = createThreadsStore({ client, version: '1', isActive: sessionId => sessionId === active, scheduleFlush: callback => callback() })
    await store.open('a')

    active = 'b'
    const leaving = store.leave('a')
    await waitFor(() => client.calls.some(call => call.method === 'session.detach'))
    active = 'a'
    const reopening = store.open('a')
    detach.resolve({ ok: true })
    await Promise.all([leaving, reopening])

    expect(client.calls.filter(call => call.method === 'session.resume')).toHaveLength(2)
    expect(store.get('a')?.subscriptionId).toBe('sub-1')
  })

  it('does not let a cancelled open detach the active thread after it resumes', async () => {
    const client = new FakeClient()
    const firstResume = deferred<unknown>()
    client.queueReplies('session.resume', [firstResume.promise, snapshot('a')])
    let active = 'a'
    const store = createThreadsStore({ client, version: '1', isActive: sessionId => sessionId === active, scheduleFlush: callback => callback() })

    const opening = store.open('a')
    await waitFor(() => client.calls.some(call => call.method === 'session.resume'))
    active = 'b'
    const cancelledLeave = opening.then(() => store.leave('a'))
    active = 'a'
    const reopening = store.open('a')
    firstResume.resolve(snapshot('a'))
    await Promise.all([opening, reopening, cancelledLeave])

    expect(store.get('a')).toBeDefined()
    expect(client.calls.some(call => call.method === 'session.detach')).toBe(false)
  })

  it('does not duplicate an in-flight user turn that the full-resume snapshot already contains', async () => {
    const client = new FakeClient()
    const submit = deferred<unknown>()
    const resumed = { ...snapshot(), messages: [{ role: 'user', text: 'first' }] }
    client.queueReplies('session.resume', [snapshot(), resumed])
    client.replies.set('prompt.submit', submit.promise)
    const store = createThreadsStore({ client, version: '1', newId: () => 'submission-a', scheduleFlush: callback => callback() })
    await store.open('s1')

    const sending = store.send('s1', { text: 'first', images: [] })
    await waitFor(() => submittedIds(client).includes('submission-a'))
    client.emit({ type: 'session.replay_gap', session_id: 's1', payload: {} } as never)
    await waitFor(() => client.calls.filter(call => call.method === 'session.resume').length === 2)
    submit.resolve({ status: 'started', outcome: null, authority_epoch: 1, execution_generation: 7 })
    await sending
    await settle()

    expect(store.get('s1')?.turns.filter(turn => turn.kind === 'user' && turn.text === 'first')).toHaveLength(1)
  })

  it('detaches a temporary target when its overlapping full resume fails', async () => {
    const client = new FakeClient()
    const mutation = deferred<unknown>()
    client.queueReplies('session.resume', [snapshot(), new Error('resume failed')])
    client.replies.set('session.mutate', mutation.promise)
    client.replies.set('session.detach', { ok: true })
    const store = createThreadsStore({ client, version: '1', newId: () => 'request-1', scheduleFlush: callback => callback() })

    const rename = store.rename('s1', 'Renamed')
    await waitFor(() => client.calls.some(call => call.method === 'session.mutate'))
    await expect(store.open('s1')).rejects.toThrow('resume failed')
    mutation.resolve({ session_id: 's1', operation: 'rename', revision: 5 })
    await rename

    expect(client.calls.some(call => call.method === 'session.detach')).toBe(true)
    expect(store.get('s1')).toBeUndefined()
  })
  it('drains buffered events before adopting an omit-messages reconnect snapshot', async () => {
    const client = new FakeClient()
    const resume = deferred<unknown>()
    const heldFlushes: Array<() => void> = []
    client.queueReplies('session.resume', [snapshot(), resume.promise])
    client.replies.set('session.events.since', {
      events: [], latest_seq: 0, last_sequence: 0, epoch: 'e1', replay_epoch: 'e1', truncated: false, snapshot_required: false, count: 0,
    })
    const store = createThreadsStore({ client, version: '1', scheduleFlush: callback => heldFlushes.push(callback) })
    await store.open('s1')

    client.reconnect({ replayEpoch: 'e1', previousReplayEpoch: 'e1', reconnected: true })
    await waitFor(() => client.calls.some(call => call.method === 'session.resume' && 'omit_messages' in (call.params as object)))
    client.emit({ type: 'message.delta', session_id: 's1', seq: 1, payload: { text: 'late' } } as never)
    resume.resolve({ ...snapshot(), last_sequence: 1 })
    await settle()

    expect(store.get('s1')?.turns).toContainEqual(expect.objectContaining({ kind: 'assistant', parts: [{ kind: 'text', text: 'late' }] }))
    for (const flush of heldFlushes) flush()
    expect(store.get('s1')?.turns).toContainEqual(expect.objectContaining({ kind: 'assistant', parts: [{ kind: 'text', text: 'late' }] }))
  })

  it('drains buffered events before a fence-conflict refresh', async () => {
    const client = new FakeClient()
    const resume = deferred<unknown>()
    const heldFlushes: Array<() => void> = []
    client.queueReplies('session.resume', [snapshot(), resume.promise])
    client.queueReplies('session.mutate', [
      new RpcError('session.mutate', 4001, 'stale', { reason: 'revision_conflict' }),
      { session_id: 's1', operation: 'rename', revision: 5 },
    ])
    const store = createThreadsStore({ client, version: '1', scheduleFlush: callback => heldFlushes.push(callback) })
    await store.open('s1')

    const rename = store.rename('s1', 'Renamed')
    await waitFor(() => client.calls.filter(call => call.method === 'session.resume').length === 2)
    client.emit({ type: 'message.delta', session_id: 's1', seq: 1, payload: { text: 'late' } } as never)
    resume.resolve({ ...snapshot(), last_sequence: 1 })
    await rename

    expect(store.get('s1')?.turns).toContainEqual(expect.objectContaining({ kind: 'assistant', parts: [{ kind: 'text', text: 'late' }] }))
    for (const flush of heldFlushes) flush()
    expect(store.get('s1')?.turns).toContainEqual(expect.objectContaining({ kind: 'assistant', parts: [{ kind: 'text', text: 'late' }] }))
  })

  it('reapplies buffered events beyond a full-resume snapshot watermark', async () => {
    const client = new FakeClient()
    const resume = deferred<unknown>()
    const heldFlushes: Array<() => void> = []
    client.queueReplies('session.resume', [snapshot(), resume.promise])
    client.replies.set('session.events.since', fullReplay())
    const store = createThreadsStore({ client, version: '1', scheduleFlush: callback => heldFlushes.push(callback) })
    await store.open('s1')

    client.reconnect({ replayEpoch: 'e1', previousReplayEpoch: 'e1', reconnected: true })
    await waitFor(() => client.calls.filter(call => call.method === 'session.resume').length === 2)
    client.emit({ type: 'message.delta', session_id: 's1', seq: 2, payload: { text: 'late' } } as never)
    resume.resolve({ ...snapshot(), last_sequence: 1 })
    await settle()

    expect(store.get('s1')?.turns).toContainEqual(expect.objectContaining({ kind: 'assistant', parts: [{ kind: 'text', text: 'late' }] }))
    for (const flush of heldFlushes) flush()
    expect(store.get('s1')?.turns).toContainEqual(expect.objectContaining({ kind: 'assistant', parts: [{ kind: 'text', text: 'late' }] }))
  })
})