/*
 * ALLEEN VOOR TESTS: nep-vensters voor de bestandsconnector van @binnenzak/connectors. Geen
 * netwerk; productiecode importeert dit nooit.
 */
import type { FileWindow } from '@binnenzak/connectors'

/**
 * Een venster zonder File System Access API, zoals Safari en iPad (B-06): de connector valt terug
 * op een download (<a download>) om te bewaren en een upload (<input type=file>) om te openen.
 */
export function safariWindow() {
  const downloads: { name: string; blob: Blob }[] = []
  let upload: File | null = null
  let lastBlob: Blob | null = null
  const w: FileWindow = {
    document: {
      createElement: ((tag: string) => {
        if (tag === 'a') {
          const a = { href: '', download: '', rel: '', click: () => downloads.push({ name: a.download, blob: lastBlob! }) }
          return a
        }
        const handlers: Record<string, () => void> = {}
        const input = {
          type: '',
          accept: '',
          files: null as File[] | null,
          addEventListener: (ev: string, fn: () => void) => (handlers[ev] = fn),
          click: () => {
            input.files = upload ? [upload] : []
            queueMicrotask(() => (upload ? handlers.change?.() : handlers.cancel?.()))
          },
        }
        return input
      }) as unknown as Document['createElement'],
    },
    URL: {
      createObjectURL: (b: Blob) => {
        lastBlob = b
        return 'blob:test'
      },
      revokeObjectURL: () => {},
    },
    setTimeout: () => 0,
  }
  return {
    window: w,
    downloads,
    /** Het volgende bestand dat de gebruiker kiest bij Openen. `size` overschrijft de grootte. */
    choose: (text: string, name = 'gekozen.binnenzak', size?: number) => {
      upload = new File([text], name)
      if (size !== undefined) Object.defineProperty(upload, 'size', { value: size })
    },
  }
}

/**
 * Een venster met de File System Access API (Chrome, Edge). `gone()` laat het gekozen bestand
 * verdwijnen, zodat terugschrijven een NotFoundError geeft.
 */
export function chromeWindow() {
  const base = safariWindow()
  let text = ''
  let name = 'gekozen.binnenzak'
  let present = true
  let modified = 1
  const handle = {
    kind: 'file' as const,
    get name() {
      return name
    },
    async getFile() {
      if (!present) throw new DOMException('weg', 'NotFoundError')
      return new File([text], name, { lastModified: modified })
    },
    async createWritable() {
      return {
        write: async (b: Blob) => {
          text = await b.text()
          modified++
        },
        close: async () => {},
      }
    },
    queryPermission: async () => 'granted' as const,
  }
  const w: FileWindow = {
    ...base.window,
    showOpenFilePicker: async () => [handle],
    showSaveFilePicker: async () => handle,
  }
  return {
    window: w,
    choose: (t: string, n = 'gekozen.binnenzak') => {
      text = t
      name = n
      present = true
    },
    gone: () => {
      present = false
    },
    text: () => text,
  }
}
