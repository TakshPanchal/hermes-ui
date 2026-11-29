import type { ThreadsStore } from '../state/threads-store'
import type { View } from '../state/ui'

export function cwdForNewThread(view: View, threads: Pick<ThreadsStore, 'get'>): string | null {
  return view.kind === 'thread' ? threads.get(view.sessionId)?.cwd ?? null : view.cwd
}
