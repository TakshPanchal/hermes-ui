import * as Toast from '@kobalte/core/toast'
import { onCleanup, type JSX } from 'solid-js'

function show(kind: 'error' | 'info', message: string): void {
  const textClass = kind === 'error' ? 'text-danger' : 'text-fg'
  Toast.toaster.show(props => <Toast.Toast toastId={props.toastId} class={`rounded-md border border-border bg-surface px-3 py-2 ${textClass}`} onKeyDown={event => {
    if (event.key === 'Escape') event.stopPropagation()
  }}>
    <Toast.Description>{message}</Toast.Description>
    <Toast.CloseButton class="ml-3 text-fg-muted">Close</Toast.CloseButton>
  </Toast.Toast>)
}

function UndoToast(props: { toastId: number; message: string; opts: { onUndo: () => void; onExpire: () => void; ms?: number } }): JSX.Element {
  let settled = false
  const settle = (callback: () => void) => {
    if (!settled) {
      settled = true
      callback()
    }
  }
  onCleanup(() => settle(props.opts.onExpire))
  return <Toast.Toast toastId={props.toastId} duration={props.opts.ms ?? 5_000} class="rounded-md border border-border bg-surface px-3 py-2 text-fg" onKeyDown={event => {
    if (event.key === 'Escape') event.stopPropagation()
  }}>
    <Toast.Description>{props.message}</Toast.Description>
    <button class="mt-2 text-ink underline" onClick={() => {
      settle(props.opts.onUndo)
      Toast.toaster.dismiss(props.toastId)
    }}>Undo</button>
    <Toast.CloseButton class="ml-3 text-fg-muted">Close</Toast.CloseButton>
  </Toast.Toast>
}

export interface Toasts {
  error(message: string): void
  info(message: string): void
  undo(message: string, opts: { onUndo: () => void; onExpire: () => void; ms?: number }): void
}

export const toasts: Toasts = {
  error: message => { show('error', message) },
  info: message => { show('info', message) },
  undo: (message, opts) => {
    Toast.toaster.show(props => <UndoToast toastId={props.toastId} message={message} opts={opts} />)
  },
}

export function ToastRegion(): JSX.Element {
  return <Toast.Region class="fixed right-3 bottom-3 z-50"><Toast.List /></Toast.Region>
}
