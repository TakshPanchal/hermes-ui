import { describe, expect, it, vi } from 'vitest'
import { comboOf, installGlobalKeys, IS_MAC } from '../../../src/lib/keys'

const event = (key: string, modifiers: Partial<KeyboardEvent> = {}) => ({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...modifiers })

describe('keyboard combinations', () => {
  it('normalizes platform modifiers and shifted brackets', () => {
    expect(comboOf(event('K', { metaKey: true }), true)).toBe('mod+k')
    expect(comboOf(event('{', { ctrlKey: true, shiftKey: true }), false)).toBe('mod+shift+[')
    expect(comboOf(event('}', { ctrlKey: true, shiftKey: true }), false)).toBe('mod+shift+]')
    expect(comboOf({ ...event(''), key: null as unknown as string }, false)).toBe('')
    expect(comboOf(event('F2'), true)).toBe('f2')
    expect(comboOf(event('Escape'), true)).toBe('escape')
  })

  it('handles mapped keydowns and prevents the browser default', () => {
    const target = new EventTarget() as Window
    const action = vi.fn()
    const remove = installGlobalKeys({ 'mod+k': action }, target)
    const keydown = new KeyboardEvent('keydown', { key: 'k', [IS_MAC ? 'metaKey' : 'ctrlKey']: true, cancelable: true })
    target.dispatchEvent(keydown)
    expect(action).toHaveBeenCalledOnce()
    expect(keydown.defaultPrevented).toBe(true)
    remove()
  })

  it.each([
    ['default prevented', (event: KeyboardEvent) => event.preventDefault(), true],
    ['composing', (event: KeyboardEvent) => Object.defineProperty(event, 'isComposing', { value: true }), false],
  ] as const)('ignores %s keydowns', (_condition, prepare, isDefaultPrevented) => {
    const target = new EventTarget() as Window
    const action = vi.fn()
    const remove = installGlobalKeys({ 'mod+k': action }, target)
    const keydown = new KeyboardEvent('keydown', { key: 'k', [IS_MAC ? 'metaKey' : 'ctrlKey']: true, cancelable: true })
    prepare(keydown)
    target.dispatchEvent(keydown)
    expect(action).not.toHaveBeenCalled()
    expect(keydown.defaultPrevented).toBe(isDefaultPrevented)
    remove()
  })
})
