import { createEffect, createMemo, createRoot } from 'solid-js'
import { setFaviconBadge } from '../lib/favicon'
import type { SessionsStore } from './sessions-store'
import type { ThreadsStore } from './threads-store'
import type { ThreadStatus } from './types'

export function attentionTitle(count: number): string {
  return count > 0 ? `(${count}) Hermes` : 'Hermes'
}

export function notificationFor(from: ThreadStatus, to: ThreadStatus): 'needs-you' | 'finished' | null {
  if (to === 'needs-you' && from !== 'needs-you') return 'needs-you'
  return from === 'working' && to === 'idle' ? 'finished' : null
}

export interface Attention {
  count(): number
  onTransition(sessionId: string, from: ThreadStatus, to: ThreadStatus): void
  dispose(): void
}

export function createAttention(deps: {
  threads: Pick<ThreadsStore, 'attachedIds' | 'status' | 'get'>
  sessions: Pick<SessionsStore, 'rows' | 'isUnreadAway' | 'liveStatus'>
  titleOf: (sessionId: string) => string
  doc?: Document
  notify?: (title: string, body: string) => void
}): Attention {
  const doc = deps.doc ?? document
  const activate = () => {
    doc.removeEventListener('click', activate)
    doc.removeEventListener('keydown', activate)
    if (!('Notification' in window) || Notification.permission !== 'default') return
    try {
      const permission: unknown = Notification.requestPermission()
      if (permission && typeof (permission as Promise<unknown>).then === 'function') {
        void (permission as Promise<unknown>).catch(() => undefined)
      }
    } catch {
      // Notification permission is unavailable in some browser contexts.
    }
  }
  doc.addEventListener('click', activate)
  doc.addEventListener('keydown', activate)

  const notify = deps.notify ?? ((title: string, body: string) => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return
    new Notification(title, { body })
  })
  const { count, dispose } = createRoot(dispose => {
    const count = createMemo(() => {
      const attached = new Set(deps.threads.attachedIds())
      const actionableAttached = [...attached].filter(id => deps.threads.status(id) === 'needs-you' || deps.threads.get(id)?.unread).length
      const away = deps.sessions.rows().filter(row => !attached.has(row.session_id) && (deps.sessions.isUnreadAway(row.session_id) || deps.sessions.liveStatus(row.session_id) === 'waiting')).length
      return actionableAttached + away
    })
    createEffect(() => {
      const current = count()
      doc.title = attentionTitle(current)
      setFaviconBadge(current > 0, doc)
    })
    return { count, dispose }
  })

  return {
    count,
    onTransition(sessionId, from, to) {
      const kind = notificationFor(from, to)
      if (!kind || !doc.hidden) return
      notify(kind === 'needs-you' ? 'Hermes needs you' : 'Hermes finished', deps.titleOf(sessionId))
    },
    dispose: () => {
      doc.removeEventListener('click', activate)
      doc.removeEventListener('keydown', activate)
      dispose()
    },
  }
}
