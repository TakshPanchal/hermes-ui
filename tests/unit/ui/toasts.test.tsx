import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library'
import * as Toast from '@kobalte/core/toast'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastRegion, toasts } from '../../../src/ui/toasts'

afterEach(() => {
  cleanup()
  Toast.toaster.clear()
})

describe('undo toasts', () => {
  it('expires once when Kobalte closes without undo', () => {
    const onUndo = vi.fn()
    const onExpire = vi.fn()
    const view = render(() => <ToastRegion />)

    toasts.undo('Thread deleted', { onUndo, onExpire, ms: 100 })
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    view.unmount()
    expect(onExpire).toHaveBeenCalledOnce()
    expect(onUndo).not.toHaveBeenCalled()
  })

  it('never expires after undo', () => {
    const onUndo = vi.fn()
    const onExpire = vi.fn()
    const view = render(() => <ToastRegion />)

    toasts.undo('Thread deleted', { onUndo, onExpire, ms: 100 })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    view.unmount()
    expect(onUndo).toHaveBeenCalledOnce()
    expect(onExpire).not.toHaveBeenCalled()
  })

  it('contains Escape so the global interrupt shortcut cannot receive it', () => {
    const globalEscape = vi.fn()
    window.addEventListener('keydown', globalEscape)
    try {
      render(() => <ToastRegion />)
      toasts.info('Saved')

      fireEvent.keyDown(screen.getByText('Saved'), { key: 'Escape' })

      expect(globalEscape).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('keydown', globalEscape)
    }
  })
})
