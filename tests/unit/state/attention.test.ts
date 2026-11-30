import { describe, expect, it, vi } from 'vitest'
import { setFaviconBadge } from '../../../src/lib/favicon'
import { attentionTitle, createAttention, notificationFor } from '../../../src/state/attention'

describe('attention', () => {
  it('counts actionable attached and away threads, updates title, and only notifies while hidden', () => {
    const doc = document.implementation.createHTMLDocument('test')
    Object.defineProperty(doc, 'hidden', { value: true, configurable: true })
    const notify = vi.fn()
    const attention = createAttention({
      threads: { attachedIds: () => ['a'], status: () => 'needs-you', get: () => undefined },
      sessions: { rows: () => [{ session_id: 'b' }, { session_id: 'c' }] as never, isUnreadAway: id => id === 'b', liveStatus: id => id === 'c' ? 'waiting' : null },
      titleOf: id => `Thread ${id}`,
      doc,
      notify,
    })

    expect(attention.count()).toBe(3)
    expect(doc.title).toBe('(3) Hermes')
    attention.onTransition('a', 'idle', 'needs-you')
    expect(notify).toHaveBeenCalledWith('Hermes needs you', 'Thread a')
    expect(attentionTitle(0)).toBe('Hermes')
    expect(notificationFor('working', 'idle')).toBe('finished')
    attention.dispose()
  })

  it('counts attached unread threads once even when they are unread away', () => {
    const attention = createAttention({
      threads: {
        attachedIds: () => ['attached-unread', 'needs-you'],
        status: id => id === 'needs-you' ? 'needs-you' : 'idle',
        get: id => id === 'attached-unread' ? { unread: true } as never : undefined,
      },
      sessions: { rows: () => [{ session_id: 'attached-unread' }, { session_id: 'needs-you' }, { session_id: 'away' }] as never, isUnreadAway: () => true, liveStatus: () => null },
      titleOf: id => id,
      doc: document.implementation.createHTMLDocument('test'),
      notify: vi.fn(),
    })

    expect(attention.count()).toBe(3)
    attention.dispose()
  })

  it('handles synchronous notification permission responses', () => {
    const requestPermission = vi.fn(() => 'denied' as unknown as Promise<NotificationPermission>)
    vi.stubGlobal('Notification', class {
      static permission = 'default'
      static requestPermission = requestPermission
    })
    try {
      const doc = document.implementation.createHTMLDocument('test')
      Object.defineProperty(doc, 'hidden', { value: true, configurable: true })
      const attention = createAttention({
        threads: { attachedIds: () => [], status: () => null, get: () => undefined },
        sessions: { rows: () => [], isUnreadAway: () => false, liveStatus: () => null },
        titleOf: id => id,
        doc,
      })

      doc.dispatchEvent(new KeyboardEvent('keydown'))
      expect(requestPermission).toHaveBeenCalledOnce()
      expect(() => attention.onTransition('a', 'idle', 'needs-you')).not.toThrow()
      attention.dispose()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('does not request notification permission until a user gesture occurs', () => {
    const requestPermission = vi.fn(() => 'denied' as unknown as Promise<NotificationPermission>)
    vi.stubGlobal('Notification', class {
      static permission = 'default'
      static requestPermission = requestPermission
    })
    try {
      const doc = document.implementation.createHTMLDocument('test')
      Object.defineProperty(doc, 'hidden', { value: true, configurable: true })
      const attention = createAttention({
        threads: { attachedIds: () => [], status: () => null, get: () => undefined },
        sessions: { rows: () => [], isUnreadAway: () => false, liveStatus: () => null },
        titleOf: id => id,
        doc,
      })

      attention.onTransition('a', 'idle', 'needs-you')
      expect(requestPermission).not.toHaveBeenCalled()
      doc.dispatchEvent(new KeyboardEvent('keydown'))
      expect(requestPermission).toHaveBeenCalledOnce()
      attention.onTransition('a', 'working', 'idle')
      expect(requestPermission).toHaveBeenCalledOnce()
      attention.dispose()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('requests notification permission during the activation event', () => {
    const requestPermission = vi.fn(() => 'denied' as unknown as Promise<NotificationPermission>)
    vi.stubGlobal('Notification', class {
      static permission = 'default'
      static requestPermission = requestPermission
    })
    try {
      const doc = document.implementation.createHTMLDocument('test')
      let requestedInsideEvent = false
      const attention = createAttention({
        threads: { attachedIds: () => [], status: () => null, get: () => undefined },
        sessions: { rows: () => [], isUnreadAway: () => false, liveStatus: () => null },
        titleOf: id => id,
        doc,
      })
      doc.addEventListener('keydown', () => { requestedInsideEvent = requestPermission.mock.calls.length === 1 })

      doc.dispatchEvent(new KeyboardEvent('keydown'))

      expect(requestedInsideEvent).toBe(true)
      attention.dispose()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('swallows throwing notification permission requests', () => {
    const requestPermission = vi.fn(() => { throw new Error('blocked') })
    vi.stubGlobal('Notification', class {
      static permission = 'default'
      static requestPermission = requestPermission
    })
    try {
      const doc = document.implementation.createHTMLDocument('test')
      Object.defineProperty(doc, 'hidden', { value: true, configurable: true })
      const attention = createAttention({
        threads: { attachedIds: () => [], status: () => null, get: () => undefined },
        sessions: { rows: () => [], isUnreadAway: () => false, liveStatus: () => null },
        titleOf: id => id,
        doc,
      })

      doc.dispatchEvent(new KeyboardEvent('click'))
      expect(requestPermission).toHaveBeenCalledOnce()
      expect(() => attention.onTransition('a', 'idle', 'needs-you')).not.toThrow()
      attention.dispose()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('encodes favicon colors exactly once', () => {
    const doc = document.implementation.createHTMLDocument('test')
    setFaviconBadge(true, doc)

    const link = doc.querySelector<HTMLLinkElement>('link[rel="icon"]')!
    expect(decodeURIComponent(link.href)).toContain('#e8e7e2')
    expect(decodeURIComponent(link.href)).not.toContain('%23')
  })

  it('does not notify visible documents or repeated needs-you transitions', () => {
    const doc = document.implementation.createHTMLDocument('test')
    Object.defineProperty(doc, 'hidden', { value: false, configurable: true })
    const notify = vi.fn()
    const attention = createAttention({
      threads: { attachedIds: () => [], status: () => null, get: () => undefined },
      sessions: { rows: () => [], isUnreadAway: () => false, liveStatus: () => null },
      titleOf: id => id,
      doc,
      notify,
    })

    attention.onTransition('a', 'idle', 'needs-you')
    attention.onTransition('a', 'needs-you', 'needs-you')
    expect(notify).not.toHaveBeenCalled()
    attention.dispose()
  })
})
