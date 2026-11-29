import { isServer } from 'solid-js/web'
import { expect, it } from 'vitest'

it('resolves Solid’s browser build in the client project', () => {
  expect(isServer).toBe(false)
})
