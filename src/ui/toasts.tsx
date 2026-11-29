import * as Toast from '@kobalte/core/toast'
import { onCleanup, type JSX } from 'solid-js'

function show(kind: 'error' | 'info', message: string): void {
  const textClass = kind === 'error' ? 'text-danger' : 'text-fg'
  Toast.toaster.show(props => <Toast.Toast toastId={props.toastId} class={`flex items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-[14px] shadow-lg ${textClass}`} onKeyDown={event => {
    if (event.key === 'Escape') event.stopPropagation()
  }}>
    <Toast.Description>{message}</Toast.Description>
    <Toast.CloseButton class="rounded-full px-2 py-0.5 text-fg-muted hover:bg-surface-2 hover:text-fg">Close</Toast.CloseButton>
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
  return <Toast.Toast toastId={props.toastId} duration={props.opts.ms ?? 5_000} class="flex items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-[14px] text-fg shadow-lg" onKeyDown={event => {
    if (event.key === 'Escape') event.stopPropagation()
  }}>
    <Toast.Description>{props.message}</Toast.Description>
    <button class="rounded-full bg-ink px-3 py-1 text-bg" onClick={() => {
      settle(props.opts.onUndo)
      Toast.toaster.dismiss(props.toastId)
    }}>Undo</button>
    <Toast.CloseButton class="rounded-full px-2 py-0.5 text-fg-muted hover:bg-surface-2 hover:text-fg">Close</Toast.CloseButton>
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
  return <Toast.Region class="fixed right-4 bottom-4 z-50"><Toast.List class="flex flex-col gap-2" /></Toast.Region>
}
