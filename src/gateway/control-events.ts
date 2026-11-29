/** Canonical control events the generated BackendGatewayEventMap does not list
 *  (gateway/session_pending_controls.py; upstream types them in apps/shared/src/gateway-events.ts). */
export interface PromptEventPayload {
  prompt_id: string
  execution_generation?: number | null
  kind?: 'approval' | 'clarify'
}
export interface ApprovalRequestPayload extends PromptEventPayload {
  command?: string | null
  description?: string | null
  choices?: string[] | null
  edit?: unknown
  timeout_s?: number | null
}
export interface ClarifyRequestPayload extends PromptEventPayload {
  question?: string | null
  choices?: string[] | null
  multi_select?: boolean | null
  timeout_s?: number | null
}
/** Emitted by canonical gateways on fanout overflow (gateway/session_events.py); consumers re-resume. */
export interface ReplayGapPayload {
  latest_seq?: number | null
  replay_epoch?: string | null
}
export interface ControlEventMap {
  'approval.request': ApprovalRequestPayload
  'approval.settled': PromptEventPayload
  'clarify.request': ClarifyRequestPayload
  'clarify.settled': PromptEventPayload
  'session.replay_gap': ReplayGapPayload
}
