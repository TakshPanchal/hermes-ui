/** localStorage access that degrades to no-ops where storage is unavailable (private or blocked contexts). */
export function resolveStorage(storage: Storage | undefined): Storage | undefined {
  try {
    return storage ?? localStorage
  } catch {
    return undefined
  }
}

export function readStorage(storage: Storage | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null
  } catch {
    return null
  }
}

export function writeStorage(storage: Storage | undefined, key: string, value: string): void {
  try {
    storage?.setItem(key, value)
  } catch {
    // Storage can be unavailable in private or blocked browser contexts.
  }
}

export function removeStorage(storage: Storage | undefined, key: string): void {
  try {
    storage?.removeItem(key)
  } catch {
    // Storage can be unavailable in private or blocked browser contexts.
  }
}
