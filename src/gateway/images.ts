import type { GatewayClientLike } from './client'
import { RpcError } from './client'

export const IMAGE_MIME_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
export const MAX_IMAGES = 10
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024
export type ImageCheck = { ok: true } | { ok: false; reason: string }

export function checkImage(file: { type: string; size: number }, alreadyAttached: number): ImageCheck {
  if (!IMAGE_MIME_TYPES.includes(file.type)) return { ok: false, reason: 'Only PNG, JPEG, GIF and WebP images can be attached' }
  if (alreadyAttached >= MAX_IMAGES) return { ok: false, reason: 'At most 10 images per message' }
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, reason: 'Images must be 25 MB or smaller' }
  return { ok: true }
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

export interface AttachedImage {
  path: string
  mime: string
  name: string
  /** Browser-only preview, a downscaled data URL; never sent to the gateway. */
  previewUrl?: string
}

export class ImageRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ImageRefused'
  }
}

/** `profile`: the thread's profile, so the upload lands where its session lives; omitted for the launch profile. */
export async function attachImage(client: Pick<GatewayClientLike, 'request'>, sessionId: string, file: File, profile?: string | null): Promise<AttachedImage> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const result = await client.request('image.attach_bytes', {
      session_id: sessionId,
      ...(profile === undefined || profile === null ? {} : { profile }),
      content_base64: bytesToBase64(bytes),
      filename: file.name,
    })
    if (result.attached !== true || typeof result.path !== 'string' || result.path.length === 0) {
      throw new ImageRefused(result.message ?? 'Hermes refused this image')
    }
    return {
      path: result.path,
      mime: typeof result.mime === 'string' ? result.mime : file.type,
      name: typeof result.name === 'string' ? result.name : file.name,
    }
  } catch (error) {
    if (error instanceof ImageRefused) throw error
    if (error instanceof RpcError) {
      throw new ImageRefused(error.reason === 'invalid_params' ? 'Hermes could not read this image' : error.message)
    }
    throw error
  }
}
