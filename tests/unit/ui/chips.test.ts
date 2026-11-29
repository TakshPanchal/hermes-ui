import { describe, expect, it } from 'vitest'
import { addFiles, canSend, readyImages, withPreview, type Chip } from '../../../src/ui/composer/chips'

const file = (name: string, type = 'image/png', size = 4) => new File(['test'], name, { type })
const seed = (overrides: Partial<Chip> = {}): Chip => ({
  id: 'one',
  file: file('one.png'),
  previewUrl: 'blob:one',
  status: 'local',
  attached: null,
  error: null,
  ...overrides,
})

describe('composer chips', () => {
  it('keeps accepted files local and records rejected files with their reason', () => {
    const chips = addFiles([seed()], [file('two.jpg', 'image/jpeg'), file('bad.txt', 'text/plain')], () => 'next', (input) => `blob:${input.name}`)

    expect(chips.map((chip) => [chip.status, chip.error, chip.previewUrl])).toEqual([
      ['local', null, 'blob:one'],
      ['local', null, 'blob:two.jpg'],
      ['rejected', 'Only PNG, JPEG, GIF and WebP images can be attached', 'blob:bad.txt'],
    ])
  })

  it('enforces count, upload failures, and ready images by composer mode', () => {
    const ready = seed({ status: 'ready', attached: { path: '/tmp/one.png', mime: 'image/png', name: 'one.png' } })

    expect(canSend('', [ready], 'existing')).toBe(true)
    expect(canSend(' message ', [seed()], 'new')).toBe(true)
    expect(canSend('', [seed()], 'existing')).toBe(false)
    expect(canSend('message', [seed({ status: 'failed' })], 'new')).toBe(false)
    expect(readyImages([ready, seed({ id: 'two', status: 'local' })])).toEqual([ready.attached])
  })

  it('includes a downscaled preview in ready images when thumbnail generation succeeds', async () => {
    const attached = await withPreview(
      { path: '/tmp/one.png', mime: 'image/png', name: 'one.png' },
      file('one.png'),
      async () => 'data:image/webp;base64,thumb',
    )
    const ready = seed({ status: 'ready', attached })

    expect(readyImages([ready])).toEqual([{ path: '/tmp/one.png', mime: 'image/png', name: 'one.png', previewUrl: 'data:image/webp;base64,thumb' }])
  })

  it('omits the preview from ready images when thumbnail generation fails', async () => {
    const attached = await withPreview(
      { path: '/tmp/one.png', mime: 'image/png', name: 'one.png' },
      file('one.png'),
      async () => { throw new Error('canvas unavailable') },
    )
    const ready = seed({ status: 'ready', attached })

    expect(readyImages([ready])).toEqual([{ path: '/tmp/one.png', mime: 'image/png', name: 'one.png' }])
  })
})
