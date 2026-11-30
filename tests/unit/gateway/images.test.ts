import { describe, expect, it } from 'vitest'
import { RpcError } from '../../../src/gateway/client'
import {
  attachImage,
  bytesToBase64,
  checkImage,
  ImageRefused,
  MAX_IMAGE_BYTES,
} from '../../../src/gateway/images'

describe('checkImage', () => {
  it('accepts a supported image below the count and size caps', () => {
    expect(checkImage({ type: 'image/png', size: 1 }, 9)).toEqual({ ok: true })
  })

  it('rejects unsupported types, too many images, and a 25 MiB overflow', () => {
    expect(checkImage({ type: 'text/plain', size: 1 }, 0)).toEqual({ ok: false, reason: 'Only PNG, JPEG, GIF and WebP images can be attached' })
    expect(checkImage({ type: 'image/jpeg', size: 1 }, 10)).toEqual({ ok: false, reason: 'At most 10 images per message' })
    expect(checkImage({ type: 'image/webp', size: MAX_IMAGE_BYTES + 1 }, 0)).toEqual({ ok: false, reason: 'Images must be 25 MB or smaller' })
  })
})

describe('bytesToBase64', () => {
  it('encodes bytes in chunks rather than applying a 25 MiB array as function arguments', () => {
    const bytes = new Uint8Array(100_000)
    bytes[0] = 72
    bytes[1] = 105
    expect(bytesToBase64(bytes).startsWith('SGk')).toBe(true)
  })
})

describe('attachImage', () => {
  it('uploads the exact canonical payload and returns the gateway attachment reference', async () => {
    const calls: unknown[] = []
    const client = {
      request: async (method: string, params: unknown) => {
        calls.push({ method, params })
        return { attached: true, path: '/cache/cat.png', mime: 'image/png', name: 'gateway-cat.png' }
      },
    }
    const image = new File([new Uint8Array([72, 105])], 'cat.png', { type: 'image/png' })

    await expect(attachImage(client as never, 'session-1', image)).resolves.toEqual({ path: '/cache/cat.png', mime: 'image/png', name: 'gateway-cat.png' })
    expect(calls).toEqual([{ method: 'image.attach_bytes', params: { session_id: 'session-1', content_base64: 'SGk=', filename: 'cat.png' } }])
  })

  it('names the thread\'s profile when it is known and omits it for the launch profile', async () => {
    const calls: { profile?: string }[] = []
    const client = { request: async (_method: string, params: { profile?: string }) => { calls.push(params); return { attached: true, path: '/cache/cat.png' } } }
    const image = new File([new Uint8Array([72, 105])], 'cat.png', { type: 'image/png' })

    await attachImage(client as never, 'session-1', image, 'eng')
    await attachImage(client as never, 'session-1', image, null)
    await attachImage(client as never, 'session-1', image, undefined)

    expect(calls[0]).toEqual({ session_id: 'session-1', profile: 'eng', content_base64: 'SGk=', filename: 'cat.png' })
    expect('profile' in calls[1]!).toBe(false)
    expect('profile' in calls[2]!).toBe(false)
  })

  it('normalizes refusal results and RPC validation failures for attachment chips', async () => {
    const image = new File(['x'], 'cat.png', { type: 'image/png' })
    const refused = { request: async () => ({ attached: false, message: 'image rejected' }) }
    await expect(attachImage(refused as never, 'session-1', image)).rejects.toMatchObject<{ message: string }>({ message: 'image rejected' })

    const invalid = { request: async () => { throw new RpcError('image.attach_bytes', 4001, 'bad image', { reason: 'invalid_params' }) } }
    await expect(attachImage(invalid as never, 'session-1', image)).rejects.toMatchObject<{ message: string }>({ message: 'Hermes could not read this image' })
  })
})
