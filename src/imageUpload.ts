import { isSafeImageDataUrl } from './sanitize'

/*
 * Turns a user-picked image file into a data-URL that the sanitizer accepts (issue #51).
 *
 * Why: the pickers accept `image/*`, but the sanitizer (sanitize.ts) only keeps
 * png/jpeg/gif/webp data-URLs. Without this step an AVIF/SVG/BMP/HEIC image would
 * show up in the editor and then silently disappear on the next load or save: data
 * loss. We convert such formats locally via a canvas instead of widening the
 * allowlist (SVG in particular can carry script and external references).
 * ADR-0003 punt 6: images are embedded as data-URL and downscaled to max 1600 px.
 *
 * Everything runs in the browser; nothing is sent anywhere (ADR-0001).
 */

export const MAX_IMAGE_EDGE = 1600

// Kept byte-for-byte when small enough, so animated GIFs and existing quality survive.
const KEEP_AS_IS = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
// Photo formats without transparency: JPEG is far smaller than PNG for these.
const TO_JPEG = new Set(['image/jpeg', 'image/heic', 'image/heif', 'image/bmp', 'image/tiff'])

export class ImageUploadError extends Error {}

export const IMAGE_UPLOAD_MESSAGE =
  'Deze afbeelding kan niet gelezen worden. Kies een foto in PNG-, JPEG-, GIF- of WebP-formaat.'

export const IMAGE_NO_SIZE_MESSAGE =
  'Deze afbeelding heeft geen vaste breedte en hoogte (bijvoorbeeld een SVG). Bewaar ze eerst als PNG of JPEG en probeer opnieuw.'

export interface DecodedImage {
  width: number
  height: number
  source: CanvasImageSource
  release: () => void
}

/** The browser parts, injectable because jsdom cannot decode or draw images. */
export interface ImageCodec {
  decode: (file: File) => Promise<DecodedImage>
  readOriginal: (file: File) => Promise<string>
  encode: (source: CanvasImageSource, width: number, height: number, type: 'image/png' | 'image/jpeg') => Promise<string>
}

export function scaledSize(width: number, height: number, max = MAX_IMAGE_EDGE) {
  const factor = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * factor)), height: Math.max(1, Math.round(height * factor)) }
}

const browserCodec: ImageCodec = {
  decode: (file) =>
    new Promise((resolve, reject) => {
      // Decoding via <img> from a blob: URL: in this "image" context browsers never run
      // SVG scripts nor fetch external resources referenced by the SVG.
      const url = URL.createObjectURL(file)
      const img = new Image()
      img.onload = () =>
        resolve({ width: img.naturalWidth, height: img.naturalHeight, source: img, release: () => URL.revokeObjectURL(url) })
      img.onerror = () => {
        URL.revokeObjectURL(url)
        reject(new Error('decode failed'))
      }
      img.src = url
    }),
  readOriginal: (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    }),
  encode: async (source, width, height, type) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no canvas')
    if (type === 'image/jpeg') {
      // JPEG has no alpha; paint white so transparent areas don't turn black.
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, width, height)
    }
    ctx.drawImage(source, 0, 0, width, height)
    // May throw SecurityError for a tainted canvas (some SVGs); caller turns that into a message.
    return canvas.toDataURL(type, 0.85)
  },
}

export async function fileToSafeImageDataUrl(file: File, codec: ImageCodec = browserCodec): Promise<string> {
  // file.type comes from the OS/extension and is not trusted for safety; the final
  // isSafeImageDataUrl check is what guarantees the result. This only avoids decoding junk.
  if (!file.type.startsWith('image/')) throw new ImageUploadError(IMAGE_UPLOAD_MESSAGE)

  let decoded: DecodedImage
  try {
    decoded = await codec.decode(file)
  } catch {
    // E.g. HEIC outside Safari: the browser has no decoder. Tell the user instead of storing it.
    throw new ImageUploadError(IMAGE_UPLOAD_MESSAGE)
  }

  /*
   * An SVG without width/height decodes with naturalWidth/Height = 0 in Firefox. scaledSize
   * would turn that into a 1x1 px image: the user thinks the image was added, but it is lost.
   * We refuse instead of guessing a default size, because the aspect ratio is unknown and a
   * guessed box would distort the image. `!(x >= 1)` also catches NaN.
   */
  if (!(decoded.width >= 1) || !(decoded.height >= 1)) {
    decoded.release()
    throw new ImageUploadError(IMAGE_NO_SIZE_MESSAGE)
  }

  let result: string
  try {
    const { width, height } = scaledSize(decoded.width, decoded.height)
    const fits = width === decoded.width && height === decoded.height
    if (KEEP_AS_IS.has(file.type) && fits) {
      result = await codec.readOriginal(file)
    } else {
      result = await codec.encode(decoded.source, width, height, TO_JPEG.has(file.type) ? 'image/jpeg' : 'image/png')
    }
  } catch {
    throw new ImageUploadError(IMAGE_UPLOAD_MESSAGE)
  } finally {
    decoded.release()
  }

  // Same check as on import/render, so what we store is never dropped later.
  if (!isSafeImageDataUrl(result)) throw new ImageUploadError(IMAGE_UPLOAD_MESSAGE)
  return result
}

export type PickedImage = { ok: true; src: string } | { ok: false; message: string }

/**
 * Picker helper for UI code. Returns a result instead of showing window.alert (#4): the UI
 * shows the message as a Notice, which does not block the page and fits the design system.
 * Only ImageUploadError messages reach the user; anything else gets the generic text, so no
 * internal detail ends up on screen.
 */
export async function pickedImageToDataUrl(file: File, codec?: ImageCodec): Promise<PickedImage> {
  try {
    return { ok: true, src: await fileToSafeImageDataUrl(file, codec) }
  } catch (e) {
    return { ok: false, message: e instanceof ImageUploadError ? e.message : IMAGE_UPLOAD_MESSAGE }
  }
}

// Same formats as SAFE_IMAGE_DATA_URL in sanitize.ts; captures type and payload.
const DATA_URL_PARTS = /^data:image\/(png|jpe?g|gif|webp);base64,([a-z0-9+/=\s]+)$/i

/**
 * Downscales an embedded image (pasted, or from an imported plan) to MAX_IMAGE_EDGE.
 *
 * Only accepts what the sanitizer already accepts: an embedded raster data-URL. It never
 * calls fetch() or loads a URL: converting an external image would contact a third party,
 * which is exactly the leak #4 closes (ADR-0001). The base64 is decoded locally into a File
 * so the exact same checks as an upload apply. Small images come back unchanged (same string),
 * so callers can compare to see whether anything changed.
 */
export async function dataUrlToSafeImageDataUrl(src: string, codec: ImageCodec = browserCodec): Promise<string> {
  const m = isSafeImageDataUrl(src) ? DATA_URL_PARTS.exec(src) : null
  if (!m) throw new ImageUploadError(IMAGE_UPLOAD_MESSAGE)
  const type = `image/${m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase()}`
  let bytes: Uint8Array<ArrayBuffer>
  try {
    const binary = atob(m[2].replace(/\s+/g, ''))
    bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  } catch {
    throw new ImageUploadError(IMAGE_UPLOAD_MESSAGE)
  }
  const file = new File([bytes], 'afbeelding', { type })
  // When no downscaling is needed, keep the original string instead of a re-read copy.
  return fileToSafeImageDataUrl(file, { ...codec, readOriginal: async () => src })
}
