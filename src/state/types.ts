import type { CanonicalSessionListRow } from '../gateway/contract'
import type { AttachedImage } from '../gateway/images'

/** A listed thread. `profile` is the profile it was listed under, absent when the list named none. */
export type SessionRow = CanonicalSessionListRow & { profile?: string }
export interface ModelSelection { model: string; provider: string }

export interface ToolCall {
  id: string
  name: string
  context: string | null
  args: Record<string, unknown> | null
  argsText: string | null
  status: 'running' | 'done'
  isError?: boolean
  durationS: number | null
  summary: string | null
  resultText: string | null
  inlineDiff: string | null
  progress: { progress: number; total: number | null; message: string | null } | null
}
export type AssistantPart = { kind: 'text'; text: string } | { kind: 'tool'; tool: ToolCall }
export interface TurnError { message: string; recoverable: boolean }
export interface UserTurn {
  kind: 'user'
  id: string
  text: string
  images: AttachedImage[]
  submissionId: string | null
  /** Stored row id of this message; absent until the thread is resumed after the turn. */
  rowId?: number | null
  /** Stored row id of the message just before this one: where a fork that re-asks this message ends. */
  forkRowId?: number | null
}
export interface AssistantTurn {
  kind: 'assistant'
  id: string
  turnId: string | null
  parts: AssistantPart[]
  reasoning: string
  reasoningStartedAt: number | null
  reasoningEndedAt: number | null
  generatingTool: string | null
  status: 'streaming' | 'complete' | 'error' | 'interrupted'
  error: TurnError | null
  /** UTF-16 units applied per delta segment (key = String(segment ?? 0)); drops re-sent chunks. */
  applied: Record<string, number>
}
export type Turn = UserTurn | AssistantTurn
export type Prompt =
  | { kind: 'approval'; promptId: string; executionGeneration: number; choices: string[]; command: string | null; description: string | null }
  | { kind: 'clarify'; promptId: string; executionGeneration: number; choices: string[]; question: string | null; multiSelect: boolean }
export interface QueuedSend { submissionId: string; text: string; images: AttachedImage[] }
export interface ThreadState {
  sessionId: string
  storedId: string
  subscriptionId: string | null
  revision: number
  executionGeneration: number
  replayEpoch: string
  lastSequence: number
  title: string | null
  cwd: string | null
  model: string | null
  provider: string | null
  reasoningEffort: string | null
  turns: Turn[]
  running: boolean
  prompts: Prompt[]
  error: string | null
  unread: boolean
  outbox: QueuedSend[]
}
export type ThreadStatus = 'idle' | 'working' | 'needs-you' | 'error'