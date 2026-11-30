import { relativeTime } from '../../lib/time'
import { liveStatusText, threadStatus } from '../../state/reducer'
import { rowActivity } from '../../state/sessions'
import type { SessionRow, ThreadState } from '../../state/types'

export type Glyph = 'needs-you' | 'working' | 'unread' | 'error' | 'none'

export interface RowModel {
  glyph: Glyph
  /** Relative last activity, shown at the row's right edge. */
  age: string
  /** Live status, or model and age: the row's tooltip. */
  detail: string
  /** Present for the first nine threads in visible order, which ⌘1–9 open. */
  shortcut: string | null
  canDelete: boolean
}

export function rowModel(input: {
  row: SessionRow
  thread: ThreadState | undefined
  liveRunning: boolean
  /** The gateway reports the thread waiting on an answer; covers threads not open here. */
  liveWaiting: boolean
  unreadAway: boolean
  index: number
  nowMs: number
  isMac: boolean
}): RowModel {
  const status = input.thread ? threadStatus(input.thread) : null
  const running = input.thread ? input.thread.running : input.liveRunning
  const glyph: Glyph = status === 'needs-you' || input.liveWaiting
    ? 'needs-you'
    : status === 'working' || running
      ? 'working'
      : status === 'error'
        ? 'error'
        : input.thread?.unread || input.unreadAway
          ? 'unread'
          : 'none'
  const liveText = input.thread ? liveStatusText(input.thread) : null
  const age = relativeTime(rowActivity(input.row), input.nowMs)
  return {
    glyph,
    age,
    detail: liveText ?? (running ? 'working…' : [input.row.model, age].filter(Boolean).join(' · ')),
    shortcut: input.index >= 0 && input.index < 9 ? `${input.isMac ? '⌘' : 'Ctrl+'}${input.index + 1}` : null,
    canDelete: !running,
  }
}
