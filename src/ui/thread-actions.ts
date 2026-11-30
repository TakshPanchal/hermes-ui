import type { App } from '../app-context'
import { toasts } from './toasts'

function message(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

/** Copy a thread (all of it, or what precedes one message) into a new thread and open it. */
export async function branchThread(app: App, sessionId: string, opts: { userTurnId?: string; title?: string } = {}): Promise<void> {
  try {
    const parent = app.sessions.row(sessionId)
    const profile = app.threads.profileOf(sessionId)
    const result = await app.threads.branch(sessionId, opts)
    app.sessions.insert({
      session_id: result.sessionId, id: result.sessionId, title: opts.title?.trim() || (parent?.title ? `${parent.title} (branch)` : 'Branched thread'),
      source: 'gui', started_at: Math.floor(Date.now() / 1000), message_count: 0, running: false, cwd: parent?.cwd ?? null, model: parent?.model ?? null,
      ...(profile === undefined ? {} : { profile }),
    })
    if (result.text !== null) app.ui.setDraft(result.sessionId, result.text)
    app.ui.openThread(result.sessionId, profile ?? null)
    void app.sessions.refresh().catch(() => undefined)
  } catch (error) {
    toasts.error(message(error, 'Could not branch this thread'))
  }
}

/** Take a thread back to just before one of its messages and put that message in the message box. */
export async function rewindThread(app: App, sessionId: string, userTurnId: string): Promise<void> {
  try {
    const text = await app.threads.rewind(sessionId, userTurnId)
    app.ui.setDraft(sessionId, text)
    void app.sessions.refresh().catch(() => undefined)
  } catch (error) {
    toasts.error(message(error, 'Could not rewind this thread'))
  }
}
