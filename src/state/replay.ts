import type { CanonicalEventsResult } from '../gateway/contract'
import type { AnyGatewayEvent } from '../gateway/protocol'
import type { ThreadState } from './types'

export type ReplayPlan =
  | { kind: 'apply'; events: AnyGatewayEvent[]; lastSequence: number }
  | { kind: 'full-resume' }

export function planReplay(state: Pick<ThreadState, 'replayEpoch'>, result: CanonicalEventsResult): ReplayPlan {
  if (result.snapshot_required || result.truncated || result.replay_epoch !== state.replayEpoch) return { kind: 'full-resume' }
  return {
    kind: 'apply',
    lastSequence: result.last_sequence,
    events: result.events.map(event => ({
      type: event.type,
      payload: event.payload,
      session_id: event.session_id,
      seq: event.seq,
      replay_epoch: event.replay_epoch,
      execution_generation: event.execution_generation ?? undefined,
      authority_epoch: event.authority_epoch ?? undefined,
      admission_id: event.admission_id ?? undefined,
    }) as AnyGatewayEvent),
  }
}

export function shouldStayAttached(state: ThreadState, opts: { active: boolean; submittedHere: boolean }): boolean {
  return opts.active || state.prompts.length > 0 || (opts.submittedHere && (state.running || state.unread))
}
