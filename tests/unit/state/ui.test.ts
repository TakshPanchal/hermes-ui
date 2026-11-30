import { beforeEach, describe, expect, it } from 'vitest'
import { createUiStore } from '../../../src/state/ui'

describe('UI state', () => {
  beforeEach(() => history.replaceState(null, '', '/'))

  it('keeps the open thread and its agent in the address so a reload returns to it', () => {
    const first = createUiStore()
    expect(first.view()).toEqual({ kind: 'new', cwd: null, profile: null })
    first.openThread('local/abc 1', 'eng team')
    expect(location.hash).toBe('#/p/eng%20team/t/local%2Fabc%201')
    expect(createUiStore().view()).toEqual({ kind: 'thread', sessionId: 'local/abc 1', profile: 'eng team' })

    history.replaceState(null, '', '#/t/old')
    expect(createUiStore().view()).toEqual({ kind: 'thread', sessionId: 'old', profile: null })

    first.openSection('cron', 'eng team')
    expect(createUiStore().view()).toEqual({ kind: 'section', section: 'cron', profile: 'eng team' })
    history.replaceState(null, '', '#/s/nowhere')
    expect(createUiStore().view()).toEqual({ kind: 'new', cwd: null, profile: null })

    first.openNew('/work', 'eng team')
    expect(location.hash).toBe('')
    expect(first.view()).toEqual({ kind: 'new', cwd: '/work', profile: 'eng team' })
    expect(createUiStore().view()).toEqual({ kind: 'new', cwd: null, profile: null })
  })

  it('seeds the palette search only when asked and hands a draft over once', () => {
    const store = createUiStore()
    store.openPalette('nfc')
    expect([store.paletteOpen(), store.paletteSeed()]).toEqual([true, 'nfc'])
    store.setPaletteOpen(false)
    store.setPaletteOpen(true)
    expect(store.paletteSeed()).toBe('')

    store.setDraft('s1', 'again')
    expect(store.draftFor('s1')).toBe('again')
    store.clearDraft('s1')
    expect(store.draftFor('s1')).toBeUndefined()
  })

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
    expect(store.expandedProfiles()).toBeNull()
    store.setExpandedProfiles(new Set(['default', 'eng']))
    expect(createUiStore(storage, root).expandedProfiles()).toEqual(new Set(['default', 'eng']))
    expect(store.archiveOpen('eng')).toBe(false)
    store.toggleArchive('eng')
    expect(store.archiveOpen('eng')).toBe(true)
    expect(createUiStore(storage, root).archiveOpen('eng')).toBe(true)
    store.setPanel('s1', 'subagents')
    expect(createUiStore(storage, root).panel('s1')).toBe('subagents')
    store.setPanel('s1', null)
    expect(createUiStore(storage, root).panel('s1')).toBeNull()
    store.setTheme('dark')
    store.openThread('s1')
    expect(values.get('hermes-ui.sidebar')).toBe('true')
    expect(root.dataset.theme).toBe('dark')
    expect(store.view()).toEqual({ kind: 'thread', sessionId: 's1', profile: null })
    store.setTheme('system')
    expect(root.hasAttribute('data-theme')).toBe(false)
  })

  it('restores valid persisted preferences and ignores malformed ones', () => {
    const values = new Map<string, string>([
      ['hermes-ui.sidebar', 'true'],
      ['hermes-ui.theme', 'light'],
      ['hermes-ui.expanded', '{'],
      ['hermes-ui.panels', '[["s1","bogus"],["s2","artifacts"]]'],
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
    expect(store.expandedProfiles()).toBeNull()
    expect([store.panel('s1'), store.panel('s2')]).toEqual([null, 'artifacts'])
    store.openNew('/work')
    expect(store.view()).toEqual({ kind: 'new', cwd: '/work', profile: null })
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
      store.setExpandedProfiles(new Set(['eng']))
      store.setTheme('dark')
      expect(store.sidebarCollapsed()).toBe(true)
      expect(store.expandedProfiles()).toEqual(new Set(['eng']))
      expect(store.theme()).toBe('dark')
      expect(root.dataset.theme).toBe('dark')
      store.setTheme('system')
      expect(root.hasAttribute('data-theme')).toBe(false)
    }).not.toThrow()
  })
})