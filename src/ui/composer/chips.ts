import { checkImage, type AttachedImage } from '../../gateway/images'

export type ChipStatus = 'local' | 'uploading' | 'ready' | 'failed' | 'rejected'

export interface Chip {
  id: string
  file: File
  previewUrl: string
  status: ChipStatus
  attached: AttachedImage | null
  error: string | null
}

export type ThumbnailGenerator = (file: File) => Promise<string | undefined>

export function addFiles(chips: Chip[], files: File[], makeId: () => string, makeUrl: (file: File) => string): Chip[] {
  const next = [...chips]
  let accepted = chips.filter(chip => chip.status !== 'rejected').length
  for (const file of files) {
    const result = checkImage(file, accepted)
    next.push({
      id: makeId(),
      file,
      previewUrl: makeUrl(file),
      status: result.ok ? 'local' : 'rejected',
      attached: null,
      error: result.ok ? null : result.reason,
    })
    if (result.ok) accepted += 1
  }
  return next
}

export function canSend(text: string, chips: Chip[], mode: 'existing' | 'new'): boolean {
  const usable = chips.some(chip => chip.status !== 'rejected')
  if (text.trim() === '' && !usable) return false
  if (chips.some(chip => chip.status === 'uploading' || chip.status === 'failed' || chip.status === 'rejected')) return false
  return mode === 'new' || chips.every(chip => chip.status === 'ready' || chip.status === 'rejected')
}

export function readyImages(chips: Chip[]): AttachedImage[] {
  return chips.flatMap(chip => chip.status === 'ready' && chip.attached ? [chip.attached] : [])
}

export async function createThumbnail(file: File): Promise<string | undefined> {
  if (typeof createImageBitmap !== 'function') return undefined
  let bitmap: ImageBitmap | undefined
  try {
    bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/webp')
  } catch {
    return undefined
  } finally {
    bitmap?.close()
  }
}

export async function withPreview(attached: AttachedImage, file: File, thumbnail: ThumbnailGenerator = createThumbnail): Promise<AttachedImage> {
  try {
    const previewUrl = await thumbnail(file)
    return previewUrl ? { ...attached, previewUrl } : attached
  } catch {
    return attached
  }
}
