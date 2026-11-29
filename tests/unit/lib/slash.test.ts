import { describe, expect, it } from 'vitest'
import { parseSlash } from '../../../src/lib/slash'

describe('parseSlash', () => {
  it('recognises the session commands and their arguments', () => {
    expect(parseSlash('/branch')).toEqual({ kind: 'branch', title: null })
    expect(parseSlash('  /fork  Try the other approach ')).toEqual({ kind: 'branch', title: 'Try the other approach' })
    expect(parseSlash('/rewind')).toEqual({ kind: 'rewind' })
    expect(parseSlash('/sessions')).toEqual({ kind: 'sessions' })
    expect(parseSlash('/resume')).toEqual({ kind: 'resume', query: '' })
    expect(parseSlash('/resume nfc review')).toEqual({ kind: 'resume', query: 'nfc review' })
  })

  it('leaves everything else to be sent as a normal message', () => {
    for (const text of ['hello', '/model fast', '/branching', 'see /branch', '/rewind 3', '/sessions now', '/branch a\nsecond line', '/usr/bin/env']) {
      expect(parseSlash(text), text).toBeNull()
    }
  })
})
