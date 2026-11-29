export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform)

export function comboOf(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>, isMac: boolean): string {
  const rawKey = typeof e.key === 'string' ? e.key : ''
  const key = ({ '{': '[', '}': ']' } as Record<string, string>)[rawKey] ?? rawKey.toLowerCase()
  const modifiers: string[] = []
  if (isMac ? e.metaKey : e.ctrlKey) modifiers.push('mod')
  if (e.shiftKey) modifiers.push('shift')
  if (e.altKey) modifiers.push('alt')
  return [...modifiers, key].join('+')
}

export type KeyMap = Record<string, (e: KeyboardEvent) => void>

export function installGlobalKeys(map: KeyMap, target: Window = window): () => void {
  const handler = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return
    const action = map[comboOf(event, IS_MAC)]
    if (!action) return
    event.preventDefault()
    action(event)
  }
  target.addEventListener('keydown', handler)
  return () => target.removeEventListener('keydown', handler)
}
