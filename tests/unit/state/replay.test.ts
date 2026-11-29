import { describe, expect, it } from 'vitest'
import { planReplay, shouldStayAttached } from '../../../src/state/replay'

describe('planReplay', () => {
  it('maps replay frames to gateway events when the epoch is continuous', () => {
    expect(planReplay({ replayEpoch: 'e1' }, {
      events: [{ type: 'message.delta', session_id: 's1', payload: { text: 'hi' }, replay_epoch: 'e1', seq: 8, execution_generation: 2 }],
      latest_seq: 8, last_sequence: 8, epoch: 'e1', replay_epoch: 'e1', truncated: false, snapshot_required: false, count: 1,
    })).toEqual({ kind: 'apply', lastSequence: 8, events: [{ type: 'message.delta', session_id: 's1', payload: { text: 'hi' }, replay_epoch: 'e1', seq: 8, execution_generation: 2, authority_epoch: undefined, admission_id: undefined }] })
  })

  it('requires a full snapshot for truncation, an explicit snapshot, or an epoch change', () => {
    const base = { events: [], latest_seq: 0, last_sequence: 0, epoch: 'e1', replay_epoch: 'e1', truncated: false, snapshot_required: false, count: 0 }
    expect(planReplay({ replayEpoch: 'e1' }, { ...base, truncated: true })).toEqual({ kind: 'full-resume' })
    expect(planReplay({ replayEpoch: 'e1' }, { ...base, snapshot_required: true })).toEqual({ kind: 'full-resume' })
    expect(planReplay({ replayEpoch: 'e1' }, { ...base, replay_epoch: 'e2' })).toEqual({ kind: 'full-resume' })
  })

  it('keeps active, prompted, and uncompleted submitted threads attached', () => {
    const state = { prompts: [], running: false, unread: false }
    expect(shouldStayAttached(state as never, { active: true, submittedHere: false })).toBe(true)
    expect(shouldStayAttached({ ...state, prompts: [{}] } as never, { active: false, submittedHere: false })).toBe(true)
    expect(shouldStayAttached({ ...state, running: true } as never, { active: false, submittedHere: true })).toBe(true)
    expect(shouldStayAttached(state as never, { active: false, submittedHere: true })).toBe(false)
  })
})
