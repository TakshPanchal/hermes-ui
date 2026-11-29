import { describe, expect, it } from 'vitest'
import { createUiStore } from '../../../src/state/ui'

describe('UI state', () => {
  it('persists preferences and applies a theme override', () => {
    const values = new Map<string, string>()
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    } as Storage
    const root = document.createElement('html')
    const store = createUiStore(storage, root)

    store.toggleSidebar()
    store.toggleGroup('/work')
    store.setTheme('dark')
    store.openThread('s1')
    expect(values.get('hermes-ui.sidebar')).toBe('true')
    expect(values.get('hermes-ui.collapsed')).toBe('["/work"]')
    expect(root.dataset.theme).toBe('dark')
    expect(store.view()).toEqual({ kind: 'thread', sessionId: 's1' })
    store.setTheme('system')
    expect(root.hasAttribute('data-theme')).toBe(false)
  })

  it('restores valid persisted preferences and ignores malformed groups', () => {
    const values = new Map<string, string>([
      ['hermes-ui.sidebar', 'true'],
      ['hermes-ui.theme', 'light'],
      ['hermes-ui.collapsed', '{'],
    ])
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    } as Storage
    const root = document.createElement('html')
    const store = createUiStore(storage, root)

    expect(store.sidebarCollapsed()).toBe(true)
    expect(store.theme()).toBe('light')
    expect(root.dataset.theme).toBe('light')
    expect(store.collapsedGroups()).toEqual(new Set())
    store.openNew('/work')
    expect(store.view()).toEqual({ kind: 'new', cwd: '/work' })
  })

  it('continues updating state and the DOM when storage throws', () => {
    const storage = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
      removeItem: () => { throw new Error('blocked') },
    } as unknown as Storage
    const root = document.createElement('html')

    expect(() => {
      const store = createUiStore(storage, root)
      store.toggleSidebar()
      store.toggleGroup('/work')
      store.setTheme('dark')
      expect(store.sidebarCollapsed()).toBe(true)
      expect(store.collapsedGroups()).toEqual(new Set(['/work']))
      expect(store.theme()).toBe('dark')
      expect(root.dataset.theme).toBe('dark')
      store.setTheme('system')
      expect(root.hasAttribute('data-theme')).toBe(false)
    }).not.toThrow()
  })
})
