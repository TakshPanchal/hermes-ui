import type { App } from '../../app-context'
import { toasts } from '../toasts'

/** Moves a thread into or out of the Archive at once, then syncs the gateway; a failed sync puts it back. */
export function setThreadArchived(app: App, sessionId: string, archived: boolean): void {
  if (archived) app.sessions.markArchived(sessionId)
  else app.sessions.unmarkArchived(sessionId)
  void app.threads.archive(sessionId, archived).then(
    () => {
      if (!archived) {
        void app.sessions.refresh().catch(() => undefined)
        return
      }
      app.sessions.settleArchived(sessionId)
      toasts.undo('Thread archived', { onUndo: () => setThreadArchived(app, sessionId, false), onExpire: () => undefined })
    },
    (error: unknown) => {
      if (archived) {
        app.sessions.unmarkArchived(sessionId)
      } else {
        app.sessions.markArchived(sessionId)
        app.sessions.settleArchived(sessionId)
      }
      toasts.error(error instanceof Error ? error.message : archived ? 'Could not archive thread' : 'Could not unarchive thread')
    },
  )
}
