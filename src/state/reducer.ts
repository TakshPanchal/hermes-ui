import type { CanonicalPendingPrompt, CanonicalSnapshot, TranscriptMessage } from '../gateway/contract'
import type { AnyGatewayEvent } from '../gateway/protocol'
import { isRecord } from '../lib/guards'
import type { AssistantPart, AssistantTurn, Prompt, ThreadState, ThreadStatus, ToolCall, Turn, UserTurn } from './types'

const HIDDEN_DISPLAY_KINDS = new Set(['hidden', 'internal_notification'])

/** Transcript rows → turns. Accepts the gateway's display projection (`text`, `name`, `args`) and raw stored
 *  rows (`content`, `tool_name`). Consecutive assistant and tool rows become one assistant turn, as a live turn is.
 *  `stored` is the raw row list: it locates the row that precedes each user message, and supplies tool results,
 *  which the display projection leaves out of its tool rows. */
export function turnsFromMessages(messages: TranscriptMessage[], stored: TranscriptMessage[] = messages): Turn[] {
  const storedRowIds = stored.flatMap(row => typeof row.row_id === 'number' ? [row.row_id] : [])
  const storedResults = new Map(stored.flatMap(row => row.role === 'tool' && typeof row.tool_call_id === 'string' && typeof row.content === 'string' ? [[row.tool_call_id, row.content] as const] : []))
  const turns: Turn[] = []
  messages.forEach((message, index) => {
    if (typeof message.display_kind === 'string' && HIDDEN_DISPLAY_KINDS.has(message.display_kind)) return
    const text = stringValue(message.text) || stringValue(message.content)
    if (message.role === 'user') {
      const rowId = nullableNumber(message.row_id)
      const position = rowId === null ? -1 : storedRowIds.indexOf(rowId)
      turns.push({ kind: 'user', id: `history-user-${index}`, text, images: [], submissionId: null, rowId, forkRowId: position > 0 ? storedRowIds[position - 1]! : null })
      return
    }
    if (message.role !== 'assistant' && message.role !== 'tool') return
    const reasoning = stringValue(message.reasoning)
    let part: AssistantPart | null = null
    if (message.role === 'tool') {
      part = { kind: 'tool', tool: {
        id: stringValue(message.tool_call_id) || `history-tool-${index}`,
        name: stringValue(message.name) || stringValue(message.tool_name) || 'tool',
        context: nullableString(message.context),
        args: objectOrNull(message.args),
        argsText: null,
        status: 'done',
        ...(message.is_error === true ? { isError: true } : {}),
        durationS: null,
        summary: null,
        resultText: text || storedResults.get(stringValue(message.tool_call_id)) || null,
        inlineDiff: null,
        progress: null,
      } }
    } else if (text !== '') {
      part = { kind: 'text', text }
    }
    if (part === null && reasoning === '') return
    const last = turns.at(-1)
    if (last?.kind === 'assistant') {
      turns[turns.length - 1] = { ...last, parts: part === null ? last.parts : [...last.parts, part], reasoning: [last.reasoning, reasoning].filter(Boolean).join('\n\n') }
      return
    }
    turns.push(assistant(`history-assistant-${index}`, null, part === null ? [] : [part], reasoning, 'complete'))
  })
  return turns
}

export function promptFromCanonical(prompt: CanonicalPendingPrompt): Prompt {
  if (prompt.kind === 'approval') {
    return { kind: 'approval', promptId: prompt.prompt_id, executionGeneration: prompt.execution_generation, choices: prompt.choices, command: prompt.command ?? null, description: prompt.description ?? null }
  }
  return { kind: 'clarify', promptId: prompt.prompt_id, executionGeneration: prompt.execution_generation, choices: prompt.choices, question: prompt.question ?? null, multiSelect: prompt.multi_select === true }
}

export function seedThread(snapshot: CanonicalSnapshot): ThreadState {
  return {
    sessionId: snapshot.session_id,
    storedId: snapshot.stored_session_id,
    subscriptionId: snapshot.subscription_id,
    revision: snapshot.revision,
    executionGeneration: snapshot.execution_generation,
    replayEpoch: snapshot.replay_epoch,
    lastSequence: snapshot.last_sequence,
    title: snapshot.info.title ?? null,
    cwd: snapshot.info.cwd ?? null,
    model: snapshot.info.model ?? null,
    provider: snapshot.info.provider ?? null,
    reasoningEffort: snapshot.info.reasoning_effort ?? null,
    turns: turnsFromMessages(snapshot.display_messages ?? snapshot.messages, snapshot.messages),
    running: snapshot.running,
    prompts: snapshot.prompts.map(promptFromCanonical),
    error: null,
    unread: false,
    outbox: [],
  }
}

export function adoptResume(state: ThreadState, snapshot: CanonicalSnapshot): ThreadState {
  return {
    ...state,
    subscriptionId: snapshot.subscription_id,
    revision: snapshot.revision,
    executionGeneration: snapshot.execution_generation,
    running: snapshot.running,
    prompts: snapshot.prompts.map(promptFromCanonical),
    replayEpoch: snapshot.replay_epoch,
    lastSequence: Math.max(state.lastSequence, snapshot.last_sequence),
    title: snapshot.info.title ?? null,
    cwd: snapshot.info.cwd ?? null,
    model: snapshot.info.model ?? null,
    provider: snapshot.info.provider ?? null,
    reasoningEffort: snapshot.info.reasoning_effort ?? null,
  }
}

export function addUserTurn(state: ThreadState, turn: UserTurn): ThreadState {
  return { ...state, turns: [...state.turns, turn] }
}

export function applyEvent(state: ThreadState, event: AnyGatewayEvent, now: number): ThreadState {
  if (event.session_id !== undefined && event.session_id !== state.sessionId) return state
  if (event.seq !== undefined && event.seq <= state.lastSequence) return state

  const base = applyBookkeeping(state, event)
  const payload = objectOrNull(event.payload) ?? {}
  switch (event.type) {
    case 'message.start': return startMessage(base, payload)
    case 'message.delta': return appendDelta(base, payload)
    case 'reasoning.delta':
    case 'thinking.delta': return appendReasoning(base, stringValue(payload.text), now)
    case 'reasoning.available': return setAvailableReasoning(base, stringValue(payload.text), now)
    case 'tool.generating': return updateLastAssistant(base, turn => ({ ...turn, generatingTool: stringValue(payload.name) }))
    case 'tool.start': return startTool(base, payload, now)
    case 'tool.progress': return updateTool(base, stringValue(payload.tool_id), tool => ({ ...tool, progress: { progress: numberValue(payload.progress, 0), total: nullableNumber(payload.total), message: nullableString(payload.message) } }))
    case 'tool.complete': return completeTool(base, payload)
    case 'message.complete': return completeMessage(base, payload, now)
    case 'approval.request': return addPrompt(base, approvalPrompt(payload, event.execution_generation ?? state.executionGeneration))
    case 'clarify.request': return addPrompt(base, clarifyPrompt(payload, event.execution_generation ?? state.executionGeneration))
    case 'approval.settled':
    case 'clarify.settled': return removePrompt(base, stringValue(payload.prompt_id))
    case 'approval.cancelled': return cancelApprovals(base, payload)
    case 'error': return closeForError(base, stringValue(payload.message), now)
    case 'session.title': return setTitle(base, nullableString(payload.title))
    default: return base
  }
}

export function threadStatus(state: ThreadState): ThreadStatus {
  if (state.prompts.length > 0) return 'needs-you'
  if (state.running) return 'working'
  const last = lastAssistant(state)
  if (state.error !== null || last?.status === 'error') return 'error'
  return 'idle'
}

export function liveStatusText(state: ThreadState): string | null {
  const prompt = state.prompts[0]
  if (prompt?.kind === 'approval') return `needs approval · ${prompt.command ?? prompt.description ?? ''}`.trim()
  if (prompt?.kind === 'clarify') return `question · ${prompt.question ?? ''}`
  const assistantTurn = lastAssistant(state)
  const tool = assistantTurn?.parts.find(part => part.kind === 'tool' && part.tool.status === 'running')
  if (tool?.kind === 'tool') return `running ${tool.tool.name}…`
  if (assistantTurn?.generatingTool !== null && assistantTurn?.generatingTool !== undefined) return `preparing ${assistantTurn.generatingTool}…`
  if (assistantTurn?.status === 'streaming' && assistantTurn.reasoning !== '' && !assistantTurn.parts.some(part => part.kind === 'text' && part.text !== '')) return 'thinking…'
  return state.running ? 'working…' : null
}

function applyBookkeeping(state: ThreadState, event: AnyGatewayEvent): ThreadState {
  const lastSequence = event.seq ?? state.lastSequence
  const executionGeneration = event.execution_generation ?? state.executionGeneration
  if (lastSequence === state.lastSequence && executionGeneration === state.executionGeneration) return state
  return { ...state, lastSequence, executionGeneration }
}

function startMessage(state: ThreadState, payload: Record<string, unknown>): ThreadState {
  const turnId = nullableString(payload.turn_id)
  const index = lastAssistantIndex(state)
  const last = index < 0 ? undefined : state.turns[index] as AssistantTurn
  const userFollows = index >= 0 && state.turns.slice(index + 1).some(turn => turn.kind === 'user')
  if (last?.status === 'streaming' && last.turnId === turnId && !userFollows) return state.running ? state : { ...state, running: true }
  return { ...state, running: true, turns: [...state.turns, assistant(`assistant-${state.lastSequence}`, turnId, [], '', 'streaming')] }
}

function appendDelta(state: ThreadState, payload: Record<string, unknown>): ThreadState {
  const text = nullableString(payload.text)
  if (text === null) return state

  let current = lastAssistant(state)
  let base = state
  if (current?.status !== 'streaming') {
    current = assistant(`assistant-${state.lastSequence}`, nullableString(payload.turn_id), [], '', 'streaming')
    base = { ...state, running: true, turns: [...state.turns, current] }
  }

  const key = String(nullableNumber(payload.segment) ?? 0)
  const applied = current.applied[key] ?? 0
  const offset = nullableNumber(payload.offset)
  let addition = text
  if (offset !== null) {
    if (offset + text.length <= applied) addition = ''
    else if (offset < applied) addition = text.slice(applied - offset)
  }
  const nextApplied = Math.max(applied, (offset ?? applied) + text.length)
  if (addition === '' && nextApplied === applied) return base
  return replaceLastAssistant(base, { ...current, parts: appendText(current.parts, addition), applied: { ...current.applied, [key]: nextApplied } })
}

function appendReasoning(state: ThreadState, text: string, now: number): ThreadState {
  if (text === '') return state
  return updateLastAssistant(state, turn => ({ ...turn, reasoning: turn.reasoning + text, reasoningStartedAt: turn.reasoningStartedAt ?? now }))
}

function setAvailableReasoning(state: ThreadState, text: string, now: number): ThreadState {
  if (text === '') return state
  return updateLastAssistant(state, turn => turn.reasoning === '' ? { ...turn, reasoning: text, reasoningStartedAt: turn.reasoningStartedAt ?? now } : turn)
}

function startTool(state: ThreadState, payload: Record<string, unknown>, now: number): ThreadState {
  const tool: ToolCall = {
    id: stringValue(payload.tool_id),
    name: stringValue(payload.name),
    context: nullableString(payload.context),
    args: objectOrNull(payload.args),
    argsText: nullableString(payload.args_text),
    status: 'running',
    durationS: null,
    summary: nullableString(payload.preview),
    resultText: null,
    inlineDiff: null,
    progress: null,
  }
  return updateLastAssistant(state, turn => ({ ...turn, parts: [...turn.parts, { kind: 'tool', tool }], generatingTool: null, reasoningEndedAt: turn.reasoning === '' ? turn.reasoningEndedAt : turn.reasoningEndedAt ?? now }))
}

function completeTool(state: ThreadState, payload: Record<string, unknown>): ThreadState {
  const id = stringValue(payload.tool_id)
  const update = (tool: ToolCall): ToolCall => ({
    ...tool,
    status: 'done',
    ...(typeof payload.is_error === 'boolean' ? { isError: payload.is_error } : {}),
    ...(has(payload, 'duration_s') ? { durationS: nullableNumber(payload.duration_s) } : {}),
    ...(has(payload, 'summary') ? { summary: nullableString(payload.summary) } : {}),
    ...(has(payload, 'result_text') ? { resultText: nullableString(payload.result_text) } : has(payload, 'result') ? { resultText: nullableString(payload.result) } : {}),
    ...(has(payload, 'inline_diff') ? { inlineDiff: nullableString(payload.inline_diff) } : {}),
    ...(has(payload, 'args') ? { args: objectOrNull(payload.args) } : {}),
  })
  const updated = updateTool(state, id, update)
  if (updated !== state) return updated
  const tool = update({ id, name: stringValue(payload.name), context: null, args: null, argsText: null, status: 'done', durationS: null, summary: null, resultText: null, inlineDiff: null, progress: null })
  return updateLastAssistant(state, turn => ({ ...turn, parts: [...turn.parts, { kind: 'tool', tool }] }))
}

function completeMessage(state: ThreadState, payload: Record<string, unknown>, now: number): ThreadState {
  return updateLastAssistant(state, turn => {
    const error = nullableString(payload.error)
    const text = stringValue(payload.text)
    const hasText = turn.parts.some(part => part.kind === 'text' && part.text !== '')
    return {
      ...turn,
      parts: !hasText && text !== '' ? appendText(turn.parts, text) : turn.parts,
      reasoning: turn.reasoning === '' ? stringValue(payload.reasoning) : turn.reasoning,
      reasoningEndedAt: turn.reasoningEndedAt ?? now,
      generatingTool: null,
      status: error === null ? statusValue(payload.status) : 'error',
      error: error === null ? null : { message: error, recoverable: payload.recoverable === true },
    }
  }, false)
}

function addPrompt(state: ThreadState, prompt: Prompt): ThreadState {
  return state.prompts.some(item => item.promptId === prompt.promptId) ? state : { ...state, prompts: [...state.prompts, prompt] }
}

function removePrompt(state: ThreadState, promptId: string): ThreadState {
  const prompts = state.prompts.filter(prompt => prompt.promptId !== promptId)
  return prompts.length === state.prompts.length ? state : { ...state, prompts }
}

function cancelApprovals(state: ThreadState, payload: Record<string, unknown>): ThreadState {
  const ids = Array.isArray(payload.request_ids) ? payload.request_ids.filter((id): id is string => typeof id === 'string') : []
  const prompts = state.prompts.filter(prompt => prompt.kind !== 'approval' || (ids.length > 0 && !ids.includes(prompt.promptId)))
  return prompts.length === state.prompts.length ? state : { ...state, prompts }
}

function setError(state: ThreadState, error: string): ThreadState {
  return state.error === error ? state : { ...state, error }
}

function setTitle(state: ThreadState, title: string | null): ThreadState {
  return state.title === title ? state : { ...state, title }
}

function approvalPrompt(payload: Record<string, unknown>, executionGeneration: number): Prompt {
  return { kind: 'approval', promptId: stringValue(payload.prompt_id), executionGeneration: numberValue(payload.execution_generation, executionGeneration), choices: stringArray(payload.choices), command: nullableString(payload.command), description: nullableString(payload.description) }
}

function clarifyPrompt(payload: Record<string, unknown>, executionGeneration: number): Prompt {
  return { kind: 'clarify', promptId: stringValue(payload.prompt_id), executionGeneration: numberValue(payload.execution_generation, executionGeneration), choices: stringArray(payload.choices), question: nullableString(payload.question), multiSelect: payload.multi_select === true }
}

function assistant(id: string, turnId: string | null, parts: AssistantPart[], reasoning: string, status: AssistantTurn['status']): AssistantTurn {
  return { kind: 'assistant', id, turnId, parts, reasoning, reasoningStartedAt: null, reasoningEndedAt: null, generatingTool: null, status, error: null, applied: {} }
}

function lastAssistantIndex(state: ThreadState): number {
  const index = state.turns.findLastIndex(turn => turn.kind === 'assistant')
  if (index < 0) return -1
  const turn = state.turns[index] as AssistantTurn
  return turn.status === 'streaming' || !state.turns.slice(index + 1).some(candidate => candidate.kind === 'user') ? index : -1
}

function lastAssistant(state: ThreadState): AssistantTurn | undefined {
  const last = state.turns[lastAssistantIndex(state)]
  return last?.kind === 'assistant' ? last : undefined
}

function updateLastAssistant(state: ThreadState, update: (turn: AssistantTurn) => AssistantTurn, running = state.running): ThreadState {
  const index = lastAssistantIndex(state)
  const previous = index < 0 ? undefined : state.turns[index] as AssistantTurn
  const turn = previous ?? assistant(`assistant-${state.lastSequence}`, null, [], '', 'streaming')
  const next = update(turn)
  if (previous !== undefined && next === previous && running === state.running) return state
  const turns = previous === undefined ? [...state.turns, next] : state.turns.map((current, currentIndex) => currentIndex === index ? next : current)
  return { ...state, turns, running }
}

function replaceLastAssistant(state: ThreadState, turn: AssistantTurn): ThreadState {
  const index = lastAssistantIndex(state)
  return index < 0 ? state : { ...state, turns: state.turns.map((current, currentIndex) => currentIndex === index ? turn : current) }
}

function closeForError(state: ThreadState, message: string, now: number): ThreadState {
  const turn = lastAssistant(state)
  const withError = setError(state, message)
  if (turn?.status !== 'streaming') return { ...withError, running: false }
  return {
    ...replaceLastAssistant(withError, { ...turn, status: 'error', error: { message, recoverable: false }, generatingTool: null, reasoningEndedAt: turn.reasoningEndedAt ?? now }),
    running: false,
  }
}

function updateTool(state: ThreadState, id: string, update: (tool: ToolCall) => ToolCall): ThreadState {
  const turn = lastAssistant(state)
  if (turn === undefined || !turn.parts.some(part => part.kind === 'tool' && part.tool.id === id)) return state
  return updateLastAssistant(state, current => ({ ...current, parts: current.parts.map(part => part.kind === 'tool' && part.tool.id === id ? { kind: 'tool', tool: update(part.tool) } : part) }))
}

function appendText(parts: AssistantPart[], text: string): AssistantPart[] {
  if (text === '') return parts
  const last = parts.at(-1)
  if (last?.kind === 'text') return [...parts.slice(0, -1), { kind: 'text', text: last.text + text }]
  return [...parts, { kind: 'text', text }]
}

function has(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key)
}
function stringValue(value: unknown): string { return typeof value === 'string' ? value : '' }
function nullableString(value: unknown): string | null { return typeof value === 'string' ? value : null }
function nullableNumber(value: unknown): number | null { return typeof value === 'number' ? value : null }
function numberValue(value: unknown, fallback: number): number { return typeof value === 'number' ? value : fallback }
function objectOrNull(value: unknown): Record<string, unknown> | null { return isRecord(value) ? value : null }
function stringArray(value: unknown): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [] }
function statusValue(value: unknown): AssistantTurn['status'] { return value === 'error' || value === 'interrupted' || value === 'complete' ? value : 'complete' }