import type { ThreadsStore } from '../state/threads-store'
import type { View } from '../state/ui'

export function cwdForNewThread(view: View, threads: Pick<ThreadsStore, 'get'>): string | null {
  if (view.kind === 'thread') return threads.get(view.sessionId)?.cwd ?? null
  return view.kind === 'new' ? view.cwd : null
}
