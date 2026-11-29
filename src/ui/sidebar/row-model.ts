import { relativeTime } from '../../lib/time'
import { liveStatusText, threadStatus } from '../../state/reducer'
import { rowActivity } from '../../state/sessions'
import type { SessionRow, ThreadState } from '../../state/types'

export type Glyph = 'needs-you' | 'working' | 'unread' | 'error' | 'none'

export interface RowModel {
  glyph: Glyph
  line2: string
  shortcut: string | null
  canDelete: boolean
}

export function rowModel(input: {
  row: SessionRow
  thread: ThreadState | undefined
  liveRunning: boolean
  unreadAway: boolean
  index: number
  nowMs: number
  isMac: boolean
}): RowModel {
  const status = input.thread ? threadStatus(input.thread) : null
  const running = input.thread ? input.thread.running : input.liveRunning
  const glyph: Glyph = status === 'needs-you'
    ? 'needs-you'
    : status === 'working' || running
      ? 'working'
      : status === 'error'
        ? 'error'
        : input.thread?.unread || input.unreadAway
          ? 'unread'
          : 'none'
  const liveText = input.thread ? liveStatusText(input.thread) : null
  return {
    glyph,
    line2: liveText ?? (running ? 'working…' : [input.row.model, relativeTime(rowActivity(input.row), input.nowMs)].filter(Boolean).join(' · ')),
    shortcut: input.index < 9 ? `${input.isMac ? '⌘' : 'Ctrl+'}${input.index + 1}` : null,
    canDelete: !running,
  }
}
