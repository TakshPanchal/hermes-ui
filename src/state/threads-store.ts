import { createStore, produce } from 'solid-js/store'
import type { GatewayClientLike } from '../gateway/client'
import { DisconnectedError, isFenceConflict, RpcError, TimeoutError } from '../gateway/client'
import type { AttachedImage } from '../gateway/images'
import type { AnyGatewayEvent } from '../gateway/protocol'
import { addUserTurn, adoptResume, applyEvent, seedThread, threadStatus } from './reducer'
import { planReplay, shouldStayAttached } from './replay'
import type { ModelSelection, Prompt, QueuedSend, ThreadState, ThreadStatus, UserTurn } from './types'

/** `profile` null: the launch profile. */
export interface CreateInput { cwd: string | null; model: ModelSelection | null; reasoning: string | null; profile: string | null }
export interface SendInput { text: string; images: AttachedImage[] }
export type ModelSwitchResult =
  | { status: 'applied' }
  | { status: 'confirmation_required'; confirm: string; message: string; targetModel: string; targetProvider: string }
export interface BranchResult { sessionId: string; text: string | null }
export interface ThreadsStore {
  get(sessionId: string): ThreadState | undefined
  status(sessionId: string): ThreadStatus | null
  running(sessionId: string): boolean | null
  attachedIds(): string[]
  /** The profile a thread's requests name, once known. */
  profileOf(sessionId: string): string | undefined
  open(sessionId: string): Promise<void>
  leave(sessionId: string): Promise<void>
  create(input: CreateInput): Promise<string>
  send(sessionId: string, input: SendInput): Promise<void>
  retry(sessionId: string, userTurnId: string): Promise<void>
  interrupt(sessionId: string): Promise<void>
  respondApproval(sessionId: string, promptId: string, choice: string): Promise<void>
  respondClarify(sessionId: string, promptId: string, answer: string): Promise<void>
  rename(sessionId: string, title: string): Promise<void>
  /** Archive (`true`) or restore a thread: archived threads keep their messages but leave every client's default list. */
  archive(sessionId: string, archived: boolean): Promise<void>
  remove(sessionId: string): Promise<void>
  setModel(sessionId: string, selection: ModelSelection, confirm?: string): Promise<ModelSwitchResult>
  setReasoning(sessionId: string, effort: string | null): Promise<void>
  /** Copy the thread into a new one. With `userTurnId`, copy only what precedes that message and return its text to re-ask. */
  branch(sessionId: string, opts?: { userTurnId?: string; title?: string }): Promise<BranchResult>
  /** Take the transcript back to just before a user message; returns that message's text to edit and resend. */
  rewind(sessionId: string, userTurnId: string): Promise<string>
  markRead(sessionId: string): void
  dispose(): void
}
export interface ThreadsStoreDeps {
  client: GatewayClientLike
  version: string
  scheduleFlush?: (cb: () => void) => void
  now?: () => number
  newId?: () => string
  isActive?: (sessionId: string) => boolean
  /** The profile a thread belongs to, for threads this store did not create; undefined runs it in the launch profile. */
  profileOf?: (sessionId: string) => string | undefined
  onSessionGone?: (sessionId: string) => void
  onTitle?: (sessionId: string, title: string) => void
  onTransition?: (sessionId: string, from: ThreadStatus, to: ThreadStatus) => void
}

export function createThreadsStore(deps: ThreadsStoreDeps): ThreadsStore {
  const [threads, setThreads] = createStore<Record<string, ThreadState>>({})
  const scheduleFlush = deps.scheduleFlush ?? nextFrameOrSoon
  const now = deps.now ?? Date.now
  const newId = deps.newId ?? (() => crypto.randomUUID())
  const isActive = deps.isActive ?? (() => false)
  const submittedHere = new Set<string>()
  const pendingEvents = new Map<string, AnyGatewayEvent[]>()
  const sessionWork = new Map<string, number>()
  const sessionWorkTails = new Map<string, Promise<void>>()
  const inFlightSends = new Map<string, Map<string, QueuedSend>>()
  const temporaryAttachments = new Set<string>()
  const openedTemporaryAttachments = new Set<string>()
  const detachedSessions = new Set<string>()
  const profiles = new Map<string, string>()
  let flushScheduled = false
  let replayInFlight: Promise<void> | null = null
  let replayRequested = false

  const unsubscribeEvent = deps.client.onEvent(event => {
    const sessionId = event.session_id
    if (event.type === 'session.replay_gap' && sessionId !== undefined && threads[sessionId] !== undefined) {
      void queueSessionWork(sessionId, async () => {
        try {
          await fullResume(sessionId)
          await flushOutbox(sessionId)
        } catch (error) {
          setThreadError(sessionId, error)
        }
      }).catch(() => undefined)
      return
    }
    if (sessionId === undefined || threads[sessionId] === undefined) return
    const queue = pendingEvents.get(sessionId) ?? []
    queue.push(event)
    pendingEvents.set(sessionId, queue)
    if (!flushScheduled) {
      flushScheduled = true
      scheduleFlush(flush)
    }
  })
  const unsubscribeReady = deps.client.onReady(info => {
    if (info.reconnected) scheduleReplay()
  })

  function get(sessionId: string): ThreadState | undefined { return threads[sessionId] }
  function status(sessionId: string): ThreadStatus | null { const state = threads[sessionId]; return state === undefined ? null : threadStatus(state) }
  function running(sessionId: string): boolean | null { return threads[sessionId]?.running ?? null }
  function attachedIds(): string[] { return Object.keys(threads).filter(sessionId => threads[sessionId] !== undefined) }
  function profileOf(sessionId: string): string | undefined {
    const known = profiles.get(sessionId)
    if (known !== undefined) return known
    const profile = deps.profileOf?.(sessionId)
    if (profile !== undefined) profiles.set(sessionId, profile)
    return profile
  }
  /** Spread into a request so it runs in the thread's profile. */
  function scope(sessionId: string): { profile?: string } {
    const profile = profileOf(sessionId)
    return profile === undefined ? {} : { profile }
  }

  async function open(sessionId: string): Promise<void> {
    await queueSessionWork(sessionId, async () => {
      if (temporaryAttachments.has(sessionId)) {
        openedTemporaryAttachments.add(sessionId)
        try {
          await resumeIntoStore(sessionId, false)
        } catch (error) {
          openedTemporaryAttachments.delete(sessionId)
          throw error
        }
      } else if (threads[sessionId] === undefined || detachedSessions.has(sessionId)) {
        await resumeIntoStore(sessionId, false)
        detachedSessions.delete(sessionId)
      }
      markRead(sessionId)
    })
  }

  async function leave(sessionId: string): Promise<void> {
    await queueSessionWork(sessionId, async () => {
      const state = threads[sessionId]
      if (state === undefined || shouldStayAttached(state, { active: isActive(sessionId), submittedHere: submittedHere.has(sessionId) })) return
      const subscriptionId = state.subscriptionId
      if (subscriptionId !== null) {
        detachedSessions.add(sessionId)
        await detach(sessionId, subscriptionId)
      }
      if (isActive(sessionId)) return
      drop(sessionId)
      detachedSessions.delete(sessionId)
      submittedHere.delete(sessionId)
    })
  }

  async function create(input: CreateInput): Promise<string> {
    const requestId = newId()
    const snapshot = await call(() => deps.client.request('session.create', createParams(input, requestId, deps.version)), undefined)
    if (input.profile !== null) profiles.set(snapshot.session_id, input.profile)
    setThreads(snapshot.session_id, seedThread(snapshot))
    submittedHere.add(snapshot.session_id)
    return snapshot.session_id
  }

  async function send(sessionId: string, input: SendInput): Promise<void> {
    const state = requireThread(sessionId)
    const submissionId = newId()
    const send = { submissionId, text: input.text, images: input.images }
    const turn: UserTurn = { kind: 'user', id: `user-${submissionId}`, text: input.text, images: input.images, submissionId }
    const submittedBefore = submittedHere.has(sessionId)
    replace(sessionId, addUserTurn(state, turn))
    submittedHere.add(sessionId)
    if (deps.client.status !== 'ready' || isSessionBusy(sessionId) || requireThread(sessionId).outbox.length > 0) {
      enqueue(sessionId, send)
      if (deps.client.status === 'ready') scheduleOutboxFlush(sessionId)
      return
    }
    try {
      await submit(sessionId, send)
    } catch (error) {
      if (error instanceof DisconnectedError) {
        enqueue(sessionId, send)
        return
      }
      // A rejection is final, so the caller's error is its only trace. A timeout is not: the gateway may have
      // taken the prompt, so its turn stays and the next resume or event settles it.
      if (error instanceof RpcError) unsend(sessionId, turn.id, submittedBefore)
      throw error
    }
  }

  /** Take back the optimistic turn of a send the gateway refused. */
  function unsend(sessionId: string, userTurnId: string, submittedBefore: boolean): void {
    const state = threads[sessionId]
    if (state === undefined) return
    replace(sessionId, { ...state, turns: state.turns.filter(turn => turn.id !== userTurnId) })
    if (!submittedBefore && state.outbox.length === 0 && !inFlightSends.has(sessionId)) submittedHere.delete(sessionId)
  }

  async function retry(sessionId: string, userTurnId: string): Promise<void> {
    const turn = requireThread(sessionId).turns.find(item => item.kind === 'user' && item.id === userTurnId)
    if (turn?.kind !== 'user') throw new Error(`User turn not found: ${userTurnId}`)
    await send(sessionId, { text: turn.text, images: turn.images })
  }

  async function interrupt(sessionId: string): Promise<void> {
    await fenced(sessionId, state => deps.client.request('session.interrupt', { ...scope(sessionId), session_id: sessionId, execution_generation: state.executionGeneration }))
  }

  async function respondApproval(sessionId: string, promptId: string, choice: string): Promise<void> {
    await respond(sessionId, promptId, prompt => {
      if (prompt.kind !== 'approval') throw new Error(`Approval prompt not found: ${promptId}`)
      return deps.client.request('approval.respond', { ...scope(sessionId), session_id: sessionId, execution_generation: prompt.executionGeneration, prompt_id: promptId, choice })
    })
  }

  async function respondClarify(sessionId: string, promptId: string, answer: string): Promise<void> {
    await respond(sessionId, promptId, prompt => {
      if (prompt.kind !== 'clarify') throw new Error(`Clarify prompt not found: ${promptId}`)
      return deps.client.request('clarify.respond', { session_id: sessionId, execution_generation: prompt.executionGeneration, prompt_id: promptId, answer })
    })
  }

  async function rename(sessionId: string, title: string): Promise<void> {
    await withMutationTarget(sessionId, async () => {
      const result = await fenced(sessionId, current => deps.client.request('session.mutate', { session_id: sessionId, request_id: newId(), expected_revision: current.revision, operation: 'rename', payload: { title } }))
      applyMutationReceipt(sessionId, result, { title })
    }, threads[sessionId])
  }

  async function archive(sessionId: string, archived: boolean): Promise<void> {
    await withMutationTarget(sessionId, async () => {
      const result = await fenced(sessionId, current => deps.client.request('session.mutate', { session_id: sessionId, request_id: newId(), expected_revision: current.revision, operation: 'archive', payload: { archived } }))
      applyMutationReceipt(sessionId, result, {})
    }, threads[sessionId])
  }

  async function remove(sessionId: string): Promise<void> {
    const state = threads[sessionId]
    await withMutationTarget(sessionId, async () => {
      await fenced(sessionId, current => deps.client.request('session.mutate', { session_id: sessionId, request_id: newId(), expected_revision: current.revision, expected_generation: current.executionGeneration, operation: 'delete', payload: {} }))
    }, state)
    if (state !== undefined) {
      drop(sessionId)
      submittedHere.delete(sessionId)
    }
  }

  async function setModel(sessionId: string, selection: ModelSelection, confirm?: string): Promise<ModelSwitchResult> {
    let result: unknown
    await withMutationTarget(sessionId, async () => {
      result = await fenced(sessionId, current => deps.client.request('session.mutate', {
        session_id: sessionId, request_id: newId(), expected_revision: current.revision, expected_generation: current.executionGeneration,
        operation: 'model', payload: confirm === undefined ? { model: selection.model, provider: selection.provider } : { model: selection.model, provider: selection.provider, confirm },
      }))
      if (!isConfirmation(result)) applyMutationReceipt(sessionId, result, { model: selection.model, provider: selection.provider })
    }, threads[sessionId])
    if (isConfirmation(result)) return { status: 'confirmation_required', confirm: result.confirm, message: result.confirm_message, targetModel: result.target_model, targetProvider: result.target_provider }
    return { status: 'applied' }
  }

  async function setReasoning(sessionId: string, effort: string | null): Promise<void> {
    await withMutationTarget(sessionId, async () => {
      const result = await fenced(sessionId, current => deps.client.request('session.mutate', { session_id: sessionId, request_id: newId(), expected_revision: current.revision, expected_generation: current.executionGeneration, operation: 'reasoning', payload: { effort } }))
      applyMutationReceipt(sessionId, result, { reasoningEffort: effort })
    }, threads[sessionId])
  }

  async function branch(sessionId: string, opts: { userTurnId?: string; title?: string } = {}): Promise<BranchResult> {
    let branched: BranchResult | undefined
    await withMutationTarget(sessionId, async () => {
      requireIdle(sessionId)
      const payload: { title?: string; through_message_id?: number } = {}
      if (opts.title !== undefined && opts.title.trim() !== '') payload.title = opts.title.trim()
      let text: string | null = null
      if (opts.userTurnId !== undefined) {
        const turn = await savedUserTurn(sessionId, opts.userTurnId)
        if (turn.forkRowId === null || turn.forkRowId === undefined) throw new Error('Nothing comes before the first message; start a new thread instead')
        payload.through_message_id = turn.forkRowId
        text = turn.text
      }
      const result: unknown = await fenced(sessionId, current => deps.client.request('session.mutate', { session_id: sessionId, request_id: newId(), expected_revision: current.revision, expected_generation: current.executionGeneration, operation: 'branch', payload }))
      applyMutationReceipt(sessionId, result, {})
      const child = isRecord(result) ? result.branched_session_id : undefined
      if (typeof child !== 'string' || child === '') throw new Error('Hermes did not return the new thread')
      const profile = profileOf(sessionId)
      if (profile !== undefined) profiles.set(child, profile)
      branched = { sessionId: child, text }
    }, threads[sessionId])
    return branched!
  }

  async function rewind(sessionId: string, userTurnId: string): Promise<string> {
    requireIdle(sessionId)
    const turn = await savedUserTurn(sessionId, userTurnId)
    const result: unknown = await fenced(sessionId, current => deps.client.request('session.mutate', { session_id: sessionId, request_id: newId(), expected_revision: current.revision, expected_generation: current.executionGeneration, operation: 'rewind', payload: { target_message_id: turn.rowId! } }))
    applyMutationReceipt(sessionId, result, {})
    await queueSessionWork(sessionId, () => fullResume(sessionId))
    const target = isRecord(result) && isRecord(result.target_message) ? result.target_message.content : undefined
    return typeof target === 'string' ? target : turn.text
  }

  function requireIdle(sessionId: string): void {
    const state = requireThread(sessionId)
    if (state.running || state.prompts.length > 0) throw new Error('Stop the turn first')
  }

  /** The user turn with its stored row id. A message sent from this tab has none until the thread is re-read. */
  async function savedUserTurn(sessionId: string, userTurnId: string): Promise<UserTurn> {
    const users = (): UserTurn[] => requireThread(sessionId).turns.filter((turn): turn is UserTurn => turn.kind === 'user')
    const ordinal = users().findIndex(turn => turn.id === userTurnId)
    if (ordinal < 0) throw new Error(`User turn not found: ${userTurnId}`)
    const original = users()[ordinal]!
    if (typeof original.rowId === 'number') return original
    await queueSessionWork(sessionId, () => fullResume(sessionId))
    const saved = users()[ordinal]
    if (saved === undefined || typeof saved.rowId !== 'number' || saved.text !== original.text) throw new Error('This message is not saved yet; try again in a moment')
    return saved
  }

  function markRead(sessionId: string): void {
    const state = threads[sessionId]
    if (state !== undefined && state.unread) replace(sessionId, { ...state, unread: false })
  }

  function dispose(): void {
    unsubscribeEvent()
    unsubscribeReady()
    pendingEvents.clear()
  }

  function flush(): void {
    flushScheduled = false
    for (const sessionId of [...pendingEvents.keys()]) drainPending(sessionId)
  }

  function drainPending(sessionId: string): AnyGatewayEvent[] {
    const events = pendingEvents.get(sessionId) ?? []
    pendingEvents.delete(sessionId)
    applyPending(sessionId, events)
    return events
  }

  function applyPending(sessionId: string, events: AnyGatewayEvent[]): void {
    let state = threads[sessionId]
    if (state === undefined) return
    const before = threadStatus(state)
    for (const event of events) state = applyEvent(state, event, now())
    replace(sessionId, state, before)
  }

  function scheduleReplay(): void {
    if (replayInFlight !== null) {
      replayRequested = true
      return
    }
    replayInFlight = replayAttached()
      .catch(() => undefined)
      .finally(() => {
        replayInFlight = null
        if (replayRequested) {
          replayRequested = false
          scheduleReplay()
        }
      })
  }

  async function replayAttached(): Promise<void> {
    const sessions = attachedIds()
    await Promise.all(sessions.map(sessionId => queueSessionWork(sessionId, async () => {
      try {
        const state = threads[sessionId]
        if (state === undefined) return
        const result = await call(() => deps.client.request('session.events.since', { ...scope(sessionId), session_id: sessionId, last_sequence: state.lastSequence, replay_epoch: state.replayEpoch }), sessionId)
        if (threads[sessionId] === undefined) return
        const plan = planReplay(state, result)
        if (plan.kind === 'full-resume') {
          await fullResume(sessionId)
        } else {
          let replayed = requireThread(sessionId)
          for (const event of plan.events) replayed = applyEvent(replayed, event, now())
          replayed = { ...replayed, lastSequence: Math.max(replayed.lastSequence, plan.lastSequence) }
          replace(sessionId, replayed)
          await resumeIntoStore(sessionId, true)
        }
        if (threads[sessionId] !== undefined) await flushOutbox(sessionId)
      } catch (error) {
        setThreadError(sessionId, error)
      }
    })))
  }

  async function fullResume(sessionId: string): Promise<void> {
    const snapshot = await call(() => deps.client.request('session.resume', { ...scope(sessionId), session_id: sessionId, display_projection: true }), sessionId)
    const pending = drainPending(sessionId)
    const current = threads[sessionId]
    if (current === undefined) return
    let resumed = { ...seedThread(snapshot), unread: current.unread, outbox: current.outbox }
    const trailingSnapshotUsers: UserTurn[] = []
    for (const turn of resumed.turns.slice().reverse()) {
      if (turn.kind !== 'user') break
      trailingSnapshotUsers.push(turn)
    }
    const optimistic = [...current.outbox, ...(inFlightSends.get(sessionId)?.values() ?? [])]
    for (const send of optimistic) {
      const id = `user-${send.submissionId}`
      const snapshotUser = trailingSnapshotUsers.findIndex(turn => turn.text === send.text)
      if (resumed.turns.some(turn => turn.kind === 'user' && turn.id === id)) continue
      if (snapshotUser >= 0) {
        trailingSnapshotUsers.splice(snapshotUser, 1)
        continue
      }
      resumed = addUserTurn(resumed, { kind: 'user', id, text: send.text, images: send.images, submissionId: send.submissionId })
    }
    replace(sessionId, resumed)
    applyPending(sessionId, pending.filter(event => event.seq === undefined || event.seq > snapshot.last_sequence))
  }

  async function resumeIntoStore(sessionId: string, omitMessages: boolean, seedIfMissing = false): Promise<void> {
    const snapshot = await call(() => deps.client.request('session.resume', omitMessages ? { ...scope(sessionId), session_id: sessionId, omit_messages: true } : { ...scope(sessionId), session_id: sessionId, display_projection: true }), sessionId)
    drainPending(sessionId)
    const previous = threads[sessionId]
    if (omitMessages && previous === undefined && !seedIfMissing) return
    replace(sessionId, omitMessages && previous !== undefined ? adoptResume(previous, snapshot) : seedThread(snapshot))
  }

  async function flushOutbox(sessionId: string): Promise<void> {
    while (deps.client.status === 'ready') {
      const state = threads[sessionId]
      const send = state?.outbox[0]
      if (send === undefined) return
      try {
        await submit(sessionId, send)
      } catch (error) {
        if (isConnectionFailure(error)) return
        if (threads[sessionId] !== undefined) {
          dequeue(sessionId, send.submissionId)
          setThreadError(sessionId, error)
        }
        return
      }
      if (threads[sessionId] !== undefined) dequeue(sessionId, send.submissionId)
    }
  }

  async function submit(sessionId: string, send: QueuedSend): Promise<void> {
    const sends = inFlightSends.get(sessionId) ?? new Map<string, QueuedSend>()
    sends.set(send.submissionId, send)
    inFlightSends.set(sessionId, sends)
    const params = send.images.length === 0
      ? { ...scope(sessionId), session_id: sessionId, text: send.text, submission_id: send.submissionId }
      : { ...scope(sessionId), session_id: sessionId, text: send.text, submission_id: send.submissionId, attachments: send.images.map(image => ({ path: image.path, mime: image.mime })) }
    try {
      await call(() => deps.client.request('prompt.submit', params), sessionId)
    } finally {
      sends.delete(send.submissionId)
      if (sends.size === 0) inFlightSends.delete(sessionId)
    }
  }

  async function fenced<T>(sessionId: string, action: (state: ThreadState) => Promise<T>): Promise<T> {
    try {
      return await call(() => action(requireThread(sessionId)), sessionId)
    } catch (error) {
      if (!isFenceConflict(error)) throw error
      await resumeIntoStore(sessionId, true)
      return call(() => action(requireThread(sessionId)), sessionId)
    }
  }

  async function respond(sessionId: string, promptId: string, action: (prompt: Prompt) => Promise<unknown>): Promise<void> {
    const invoke = async (): Promise<void> => {
      const prompt = requireThread(sessionId).prompts.find(item => item.promptId === promptId)
      if (prompt === undefined) return
      await call(() => action(prompt), sessionId)
    }
    try { await invoke() } catch (error) {
      if (!isFenceConflict(error)) throw error
      await resumeIntoStore(sessionId, true)
      await invoke()
    }
  }

  async function withMutationTarget(sessionId: string, action: (state: ThreadState) => Promise<void>, known: ThreadState | undefined): Promise<void> {
    if (known !== undefined) {
      await action(requireThread(sessionId))
      return
    }
    temporaryAttachments.add(sessionId)
    let actionError: unknown
    try {
      await resumeIntoStore(sessionId, true, true)
      await action(requireThread(sessionId))
    } catch (error) {
      actionError = error
      throw error
    } finally {
      temporaryAttachments.delete(sessionId)
      const opened = openedTemporaryAttachments.delete(sessionId)
      if (!opened) {
        try {
          await detachTemporary(sessionId)
        } catch (error) {
          if (actionError === undefined) throw error
        }
      }
    }
  }

  async function detachTemporary(sessionId: string): Promise<void> {
    const state = threads[sessionId]
    if (state === undefined) return
    try {
      const subscriptionId = state.subscriptionId
      if (subscriptionId !== null) await detach(sessionId, subscriptionId)
    } finally {
      drop(sessionId)
      submittedHere.delete(sessionId)
    }
  }

  /** Not through `call`: a not_found here means the subscription is already gone (a gateway restart, a new replay
   *  epoch), not that the session was deleted, so it counts as detached and never reaches onSessionGone. */
  async function detach(sessionId: string, subscriptionId: string): Promise<void> {
    try {
      await deps.client.request('session.detach', { session_id: sessionId, subscription_id: subscriptionId })
    } catch (error) {
      if (!(error instanceof RpcError && error.reason === 'not_found')) throw error
    }
  }

  async function call<T>(action: () => Promise<T>, sessionId: string | undefined): Promise<T> {
    try { return await action() } catch (error) {
      if (sessionId !== undefined && error instanceof RpcError && error.reason === 'not_found') {
        drop(sessionId)
        submittedHere.delete(sessionId)
        deps.onSessionGone?.(sessionId)
      }
      throw error
    }
  }

  function queueSessionWork<T>(sessionId: string, action: () => Promise<T>): Promise<T> {
    sessionWork.set(sessionId, (sessionWork.get(sessionId) ?? 0) + 1)
    const previous = sessionWorkTails.get(sessionId) ?? Promise.resolve()
    const work = previous.then(action, action)
    const tail = work.then(() => undefined, () => undefined)
    sessionWorkTails.set(sessionId, tail)
    void tail.then(() => {
      const remaining = (sessionWork.get(sessionId) ?? 1) - 1
      if (remaining === 0) {
        sessionWork.delete(sessionId)
        if (sessionWorkTails.get(sessionId) === tail) sessionWorkTails.delete(sessionId)
      } else {
        sessionWork.set(sessionId, remaining)
      }
    })
    return work
  }

  function isSessionBusy(sessionId: string): boolean {
    return (sessionWork.get(sessionId) ?? 0) > 0
  }

  function scheduleOutboxFlush(sessionId: string): void {
    void queueSessionWork(sessionId, () => flushOutbox(sessionId)).catch(error => setThreadError(sessionId, error))
  }

  function enqueue(sessionId: string, send: QueuedSend): void {
    const state = requireThread(sessionId)
    if (!state.outbox.some(item => item.submissionId === send.submissionId)) replace(sessionId, { ...state, outbox: [...state.outbox, send] })
  }

  function dequeue(sessionId: string, submissionId: string): void {
    const state = requireThread(sessionId)
    replace(sessionId, { ...state, outbox: state.outbox.filter(send => send.submissionId !== submissionId) })
  }

  function applyMutationReceipt(sessionId: string, result: unknown, patch: Partial<Pick<ThreadState, 'title' | 'model' | 'provider' | 'reasoningEffort'>>): void {
    const state = threads[sessionId]
    if (state === undefined) return
    const revision = typeof result === 'object' && result !== null && 'revision' in result && typeof result.revision === 'number' ? result.revision : state.revision
    replace(sessionId, { ...state, ...patch, revision })
  }

  function setThreadError(sessionId: string, error: unknown): void {
    const state = threads[sessionId]
    if (state !== undefined) replace(sessionId, { ...state, error: error instanceof Error ? error.message : String(error) })
  }

  function replace(sessionId: string, state: ThreadState, previousStatus = threads[sessionId] === undefined ? null : threadStatus(threads[sessionId]!)): void {
    const previousTitle = threads[sessionId]?.title
    const nextStatus = threadStatus(state)
    if (previousStatus === 'working' && nextStatus === 'idle' && !isActive(sessionId)) state = { ...state, unread: true }
    setThreads(sessionId, state)
    // The sidebar lists threads from session.list, which only learns a title the gateway generates after the turn on its next refresh.
    if (previousTitle !== undefined && state.title && state.title !== previousTitle) deps.onTitle?.(sessionId, state.title)
    if (previousStatus !== null && previousStatus !== nextStatus) deps.onTransition?.(sessionId, previousStatus, nextStatus)
  }

  function drop(sessionId: string): void {
    setThreads(produce(current => { delete current[sessionId] }))
  }

  function requireThread(sessionId: string): ThreadState {
    const state = threads[sessionId]
    if (state === undefined) throw new Error(`Thread is not attached: ${sessionId}`)
    return state
  }

  return { get, status, running, attachedIds, profileOf, open, leave, create, send, retry, interrupt, respondApproval, respondClarify, rename, archive, remove, setModel, setReasoning, branch, rewind, markRead, dispose }
}

/** Once per frame while the tab is visible. A hidden tab gets no frames, so a timer runs the callback
 *  instead: a background thread must still reach "needs you" or "finished" to raise its notification. */
export function nextFrameOrSoon(callback: () => void, fallbackMs = 250): void {
  let done = false
  const run = () => {
    if (done) return
    done = true
    clearTimeout(timer)
    callback()
  }
  const timer = setTimeout(run, fallbackMs)
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
}

function createParams(input: CreateInput, requestId: string, version: string) {
  const params: {
    source: 'gui'
    request_id: string
    client: { name: string; version: string; kind: 'gui' }
    profile?: string
    cwd?: string
    model?: string
    provider?: string
    reasoning?: string
  } = {
    source: 'gui',
    request_id: requestId,
    client: { name: 'hermes-ui', version, kind: 'gui' },
  }
  if (input.profile !== null) params.profile = input.profile
  if (input.cwd !== null) params.cwd = input.cwd
  if (input.model !== null) {
    params.model = input.model.model
    params.provider = input.model.provider
  }
  if (input.reasoning !== null) params.reasoning = input.reasoning
  return params
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isConnectionFailure(error: unknown): boolean {
  return error instanceof DisconnectedError || error instanceof TimeoutError
}

function isConfirmation(value: unknown): value is { status: 'confirmation_required'; confirm: string; confirm_message: string; target_model: string; target_provider: string } {
  return typeof value === 'object' && value !== null &&
    (value as Record<string, unknown>).status === 'confirmation_required' &&
    typeof (value as Record<string, unknown>).confirm === 'string' &&
    typeof (value as Record<string, unknown>).confirm_message === 'string' &&
    typeof (value as Record<string, unknown>).target_model === 'string' &&
    typeof (value as Record<string, unknown>).target_provider === 'string'
}