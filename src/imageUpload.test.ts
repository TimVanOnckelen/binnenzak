import { describe, expect, it, vi } from 'vitest'
import {
  IMAGE_NO_SIZE_MESSAGE,
  IMAGE_UPLOAD_MESSAGE,
  ImageUploadError,
  dataUrlToSafeImageDataUrl,
  MAX_IMAGE_EDGE,
  fileToSafeImageDataUrl,
  pickedImageToDataUrl,
  scaledSize,
  type ImageCodec,
} from './imageUpload'
import { isSafeImageDataUrl } from './sanitize'

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const JPEG = 'data:image/jpeg;base64,/9j/4AAQ'

const file = (type: string) => new File(['x'], 'foto', { type })

/** Fake codec: jsdom cannot decode or draw images, so we stub the browser parts. */
function codec(width: number, height: number, over: Partial<ImageCodec> = {}): ImageCodec {
  return {
    decode: vi.fn(async () => ({ width, height, source: {} as CanvasImageSource, release: () => {} })),
    readOriginal: vi.fn(async (f: File) => `data:${f.type};base64,AAAA`),
    encode: vi.fn(async (_s, _w, _h, type: 'image/png' | 'image/jpeg') => (type === 'image/png' ? PNG : JPEG)),
    ...over,
  }
}

describe('fileToSafeImageDataUrl', () => {
  it.each(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])('keeps a small %s unchanged', async (type) => {
    const c = codec(800, 600)
    const url = await fileToSafeImageDataUrl(file(type), c)
    expect(url).toBe(`data:${type};base64,AAAA`)
    expect(c.encode).not.toHaveBeenCalled()
  })

  // Before this fix these formats were accepted by the picker but silently dropped by
  // the sanitizer on the next load/save: data loss.
  it.each(['image/avif', 'image/svg+xml', 'image/bmp', 'image/heic', 'image/tiff'])(
    'converts %s to an allowed raster format instead of losing it',
    async (type) => {
      const c = codec(400, 300)
      const url = await fileToSafeImageDataUrl(file(type), c)
      expect(isSafeImageDataUrl(url)).toBe(true)
      expect(c.encode).toHaveBeenCalledOnce()
    },
  )

  it('uses JPEG for photo formats without transparency and PNG otherwise', async () => {
    const c1 = codec(10, 10)
    await fileToSafeImageDataUrl(file('image/heic'), c1)
    expect(c1.encode).toHaveBeenCalledWith(expect.anything(), 10, 10, 'image/jpeg')
    const c2 = codec(10, 10)
    await fileToSafeImageDataUrl(file('image/svg+xml'), c2)
    expect(c2.encode).toHaveBeenCalledWith(expect.anything(), 10, 10, 'image/png')
  })

  it(`downscales images larger than ${MAX_IMAGE_EDGE}px (ADR-0003 punt 6)`, async () => {
    const c = codec(4000, 3000)
    await fileToSafeImageDataUrl(file('image/jpeg'), c)
    expect(c.encode).toHaveBeenCalledWith(expect.anything(), 1600, 1200, 'image/jpeg')
  })

  it('refuses a file the browser cannot decode, with a readable message', async () => {
    const c = codec(1, 1, { decode: vi.fn(async () => { throw new Error('nope') }) })
    await expect(fileToSafeImageDataUrl(file('image/heic'), c)).rejects.toBeInstanceOf(ImageUploadError)
  })

  it('refuses when the encoder returns something that is not an allowed data-URL', async () => {
    const c = codec(10, 10, { encode: vi.fn(async () => 'data:,') })
    await expect(fileToSafeImageDataUrl(file('image/bmp'), c)).rejects.toBeInstanceOf(ImageUploadError)
  })

  it('refuses a non-image file even if the picker let it through', async () => {
    const c = codec(10, 10)
    await expect(fileToSafeImageDataUrl(file('text/html'), c)).rejects.toBeInstanceOf(ImageUploadError)
    expect(c.decode).not.toHaveBeenCalled()
  })
})

describe('afbeelding zonder afmetingen (SVG zonder width/height, Firefox: naturalWidth = 0)', () => {
  it.each([
    [0, 0],
    [0, 300],
    [300, 0],
    [Number.NaN, 10],
  ])('weigert %sx%s in plaats van een afbeelding van 1×1 px te bewaren', async (w, h) => {
    const release = vi.fn()
    const c = codec(w, h, {
      decode: vi.fn(async () => ({ width: w, height: h, source: {} as CanvasImageSource, release })),
    })
    const err = await fileToSafeImageDataUrl(file('image/svg+xml'), c).catch((e) => e)
    expect(err).toBeInstanceOf(ImageUploadError)
    expect(err.message).toBe(IMAGE_NO_SIZE_MESSAGE)
    expect(c.encode).not.toHaveBeenCalled()
    expect(c.readOriginal).not.toHaveBeenCalled()
    // De gedecodeerde afbeelding (blob:-URL) wordt ook bij weigering vrijgegeven.
    expect(release).toHaveBeenCalledOnce()
  })
})

describe('scaledSize', () => {
  it('keeps aspect ratio and never upscales', () => {
    expect(scaledSize(3200, 800)).toEqual({ width: 1600, height: 400 })
    expect(scaledSize(800, 3200)).toEqual({ width: 400, height: 1600 })
    expect(scaledSize(100, 50)).toEqual({ width: 100, height: 50 })
  })
})

describe('pickedImageToDataUrl', () => {
  it('geeft de data-URL terug zonder window.alert', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const r = await pickedImageToDataUrl(file('image/png'), codec(10, 10))
    expect(r).toEqual({ ok: true, src: 'data:image/png;base64,AAAA' })
    expect(alert).not.toHaveBeenCalled()
    alert.mockRestore()
  })

  it('geeft een boodschap terug in plaats van window.alert te tonen', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const r = await pickedImageToDataUrl(file('text/html'), codec(10, 10))
    expect(r).toEqual({ ok: false, message: IMAGE_UPLOAD_MESSAGE })
    expect(alert).not.toHaveBeenCalled()
    alert.mockRestore()
  })

  it('verbergt onverwachte foutdetails voor de gebruiker', async () => {
    const c = codec(10, 10, { readOriginal: vi.fn(async () => { throw new Error('intern detail') }) })
    const r = await pickedImageToDataUrl(file('image/png'), c)
    expect(r).toEqual({ ok: false, message: IMAGE_UPLOAD_MESSAGE })
  })
})

describe('dataUrlToSafeImageDataUrl (geplakte of geïmporteerde data-URL, #4)', () => {
  // "hallo" in base64; de inhoud doet er niet toe, de nep-codec decodeert niets echt.
  const SRC = 'data:image/png;base64,aGFsbG8='

  it(`verkleint een data-URL groter dan ${MAX_IMAGE_EDGE}px`, async () => {
    const c = codec(3200, 800)
    const out = await dataUrlToSafeImageDataUrl(SRC, c)
    expect(c.encode).toHaveBeenCalledWith(expect.anything(), 1600, 400, 'image/png')
    expect(out).toBe(PNG)
  })

  it('laat een kleine data-URL ongewijzigd, zonder opnieuw te coderen', async () => {
    const c = codec(800, 600)
    expect(await dataUrlToSafeImageDataUrl(SRC, c)).toBe(SRC)
    expect(c.encode).not.toHaveBeenCalled()
  })

  it('decodeert de base64 lokaal naar een bestand met het juiste type en de juiste bytes', async () => {
    const c = codec(10, 10)
    await dataUrlToSafeImageDataUrl('data:image/jpg;base64,aGFs\nbG8=', c)
    const f = (c.decode as ReturnType<typeof vi.fn>).mock.calls[0][0] as File
    expect(f.type).toBe('image/jpeg')
    expect(new TextDecoder().decode(await f.arrayBuffer())).toBe('hallo')
  })

  it.each([
    'https://tracker.example/p.png',
    '//tracker.example/p.png',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:text/html;base64,PHNjcmlwdD4=',
    'blob:https://x/1',
  ])('weigert %s zonder iets op te halen', async (src) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response())
    const c = codec(10, 10)
    await expect(dataUrlToSafeImageDataUrl(src, c)).rejects.toBeInstanceOf(ImageUploadError)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(c.decode).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('weigert een data-URL waarvan de base64 niet te decoderen is', async () => {
    await expect(dataUrlToSafeImageDataUrl('data:image/png;base64,a', codec(10, 10))).rejects.toBeInstanceOf(ImageUploadError)
  })
})
