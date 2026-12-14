import { FormatError, READ_MAX_BYTES } from '@binnenzak/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MARKER_TEXT, runConnectorContract } from './contract'
import { AbortError, ConflictError, NotFoundError, PermissionError } from './errors'
import { createFileConnector, type FileWindow } from './file'
import type { FsaFileHandle, FsaPermissionState } from './fsa'
import type { DocumentRef, StorageConnector } from './types'

/*
 * Een echte bestandskiezer is niet te automatiseren. Deze tests gebruiken een nep-venster met
 * dezelfde vorm als de browser-API's (File System Access API, <input type=file>, <a download>).
 * De e2e-tests (apps/gezinsplan/e2e/opslag.spec.ts) controleren beide paden in Chrome.
 */

/* ---------- nep File System Access API ---------- */

class FakeDisk {
  files = new Map<string, { content: Blob; lastModified: number }>()
  clock = 1_700_000_000_000
  permission: FsaPermissionState = 'granted'
  requestAnswer: FsaPermissionState = 'granted'
  nextOpen: string | 'abort' | null = null
  nextSave: string | 'abort' = 'nieuw.binnenzak'
  saveCalls: unknown[] = []
  openCalls: unknown[] = []

  write(name: string, content: Blob | string) {
    this.files.set(name, { content: typeof content === 'string' ? new Blob([content]) : content, lastModified: ++this.clock })
  }

  handle(name: string): FsaFileHandle {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const disk = this
    return {
      kind: 'file',
      name,
      async getFile() {
        const f = disk.files.get(name)
        if (!f) throw new DOMException('weg', 'NotFoundError')
        return new File([f.content], name, { lastModified: f.lastModified })
      },
      async createWritable() {
        let buf: Blob = new Blob([])
        return {
          async write(data: Blob) {
            buf = data
          },
          async close() {
            disk.write(name, buf)
          },
        }
      },
      async queryPermission() {
        return disk.permission
      },
      async requestPermission() {
        disk.permission = disk.requestAnswer
        return disk.requestAnswer
      },
    }
  }

  window(): FileWindow {
    return {
      showOpenFilePicker: async (o: unknown) => {
        this.openCalls.push(o)
        if (this.nextOpen === 'abort' || this.nextOpen === null) throw new DOMException('weg', 'AbortError')
        return [this.handle(this.nextOpen)]
      },
      showSaveFilePicker: async (o: unknown) => {
        this.saveCalls.push(o)
        if (this.nextSave === 'abort') throw new DOMException('weg', 'AbortError')
        const name = this.nextSave
        // Elke "nieuwe" save een eigen bestand, zoals een gebruiker die een nieuwe naam kiest.
        this.nextSave = `nieuw-${this.saveCalls.length}.binnenzak`
        return this.handle(name)
      },
      document: fallbackDocument(new FakeBrowser()),
      URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} },
      setTimeout: (fn: () => void) => (fn(), 0),
    }
  }
}

/* ---------- nep terugval: <a download> en <input type=file> ---------- */

class FakeBrowser {
  downloads: { url: string; name: string; blob: Blob }[] = []
  blobs = new Map<string, Blob>()
  revoked: string[] = []
  timers: (() => void)[] = []
  nextPick: File | 'cancel' | null = null
  inputs: { accept: string; type: string }[] = []
  private n = 0

  window(): FileWindow {
    return {
      document: fallbackDocument(this),
      URL: {
        createObjectURL: (b: Blob) => {
          const url = `blob:nep/${++this.n}`
          this.blobs.set(url, b)
          return url
        },
        revokeObjectURL: (u: string) => {
          this.revoked.push(u)
        },
      },
      setTimeout: (fn: () => void) => {
        this.timers.push(fn)
        return this.timers.length
      },
    }
  }

  flushTimers() {
    this.timers.splice(0).forEach((t) => t())
  }
}

function fallbackDocument(b: FakeBrowser): FileWindow['document'] {
  return {
    createElement(tag: string) {
      if (tag === 'a') {
        const a = {
          href: '',
          download: '',
          rel: '',
          click() {
            b.downloads.push({ url: a.href, name: a.download, blob: b.blobs.get(a.href)! })
          },
        }
        return a as unknown as HTMLAnchorElement
      }
      const listeners: Record<string, (() => void)[]> = {}
      const input = {
        type: '',
        accept: '',
        files: null as File[] | null,
        addEventListener(ev: string, fn: () => void) {
          ;(listeners[ev] ??= []).push(fn)
        },
        click() {
          b.inputs.push({ accept: input.accept, type: input.type })
          const pick = b.nextPick
          b.nextPick = null
          queueMicrotask(() => {
            if (pick === null) return
            if (pick === 'cancel') return listeners.cancel?.forEach((f) => f())
            input.files = [pick]
            listeners.change?.forEach((f) => f())
          })
        },
      }
      return input as unknown as HTMLInputElement
    },
  } as unknown as FileWindow['document']
}

/* ---------- contract ---------- */

runConnectorContract('file (native, File System Access API)', () => {
  const disk = new FakeDisk()
  return { connector: createFileConnector({ window: disk.window() }) }
})

runConnectorContract('file (terugval: download en upload)', () => {
  const browser = new FakeBrowser()
  const inner = createFileConnector({ window: browser.window() })
  const saved = new Map<string, { blob: Blob; name: string }>()
  // Wat `save` downloadde, kiest de "gebruiker" later opnieuw in de bestandskiezer.
  const connector: StorageConnector = {
    ...inner,
    capabilities: () => inner.capabilities(),
    save: async (text, o) => {
      const ref = await inner.save(text, o)
      const d = browser.downloads[browser.downloads.length - 1]
      saved.set(ref.id, d)
      return ref
    },
  }
  return {
    connector,
    async reopen(ref: DocumentRef) {
      const d = saved.get(ref.id)!
      browser.nextPick = new File([d.blob], d.name, { lastModified: 1 })
      return inner.open()
    },
  }
})

/* ---------- specifiek ---------- */

afterEach(() => vi.restoreAllMocks())

describe('file: feature-detectie', () => {
  it('kiest het native pad alleen als beide kiezers bestaan', () => {
    const disk = new FakeDisk()
    expect(createFileConnector({ window: disk.window() }).capabilities()).toEqual({
      list: false,
      delete: false,
      conflictDetection: true,
      overwrite: true,
      native: true,
    })
    const onlyOpen = { ...disk.window(), showSaveFilePicker: undefined }
    expect(createFileConnector({ window: onlyOpen }).capabilities().native).toBe(false)
    expect(createFileConnector({ window: new FakeBrowser().window() }).capabilities()).toEqual({
      list: false,
      delete: false,
      conflictDetection: false,
      overwrite: false,
      native: false,
    })
  })
})

describe('file: native pad', () => {
  it('open zonder ref toont de kiezer met .binnenzak (en extra extensies van de app)', async () => {
    const disk = new FakeDisk()
    disk.write('plan.gpl', 'oud plan')
    disk.nextOpen = 'plan.gpl'
    const c = createFileConnector({
      window: disk.window(),
      extraOpenTypes: { 'application/octet-stream': ['.gpl'] },
    })
    const { ref, text } = await c.open()
    expect(text).toBe('oud plan')
    expect(ref).toMatchObject({ connector: 'file', name: 'plan.gpl' })
    expect(disk.openCalls[0]).toMatchObject({
      multiple: false,
      types: [{ accept: { 'application/vnd.binnenzak+json': ['.binnenzak'], 'application/octet-stream': ['.gpl'] } }],
    })
  })

  it('AbortError van de kiezer wordt een AbortError van de connector (geen foutmelding in de app)', async () => {
    const disk = new FakeDisk()
    disk.nextOpen = 'abort'
    disk.nextSave = 'abort'
    const c = createFileConnector({ window: disk.window() })
    await expect(c.open()).rejects.toBeInstanceOf(AbortError)
    await expect(c.save('x', { name: 'a.binnenzak' })).rejects.toBeInstanceOf(AbortError)
  })

  it('een bestand groter dan READ_MAX_BYTES wordt geweigerd vóór het inlezen', async () => {
    const read = vi.fn()
    const big = { name: 'groot.binnenzak', size: READ_MAX_BYTES + 1, lastModified: 1, arrayBuffer: read, text: read }
    const w: FileWindow = {
      ...new FakeDisk().window(),
      showOpenFilePicker: async () => [{ kind: 'file', name: 'groot.binnenzak', getFile: async () => big as unknown as File } as FsaFileHandle],
    }
    const e = await createFileConnector({ window: w }).open().catch((x: unknown) => x)
    expect(e).toBeInstanceOf(FormatError)
    expect((e as FormatError).code).toBe('te-groot')
    expect(read).not.toHaveBeenCalled()
  })

  it('ongeldige UTF-8 geeft een FormatError, geen half gelezen tekst', async () => {
    const disk = new FakeDisk()
    disk.write('x.binnenzak', new Blob([new Uint8Array([0x7b, 0xff, 0x7d])]))
    disk.nextOpen = 'x.binnenzak'
    const e = await createFileConnector({ window: disk.window() }).open().catch((x: unknown) => x)
    expect(e).toBeInstanceOf(FormatError)
  })

  it('save zonder ref toont de bewaarkiezer met de voorgestelde naam', async () => {
    const disk = new FakeDisk()
    const c = createFileConnector({ window: disk.window() })
    const ref = await c.save('{}', { name: 'Sam-gezinsplan.binnenzak' })
    expect(disk.saveCalls[0]).toMatchObject({
      suggestedName: 'Sam-gezinsplan.binnenzak',
      types: [{ accept: { 'application/vnd.binnenzak+json': ['.binnenzak'] } }],
    })
    expect(ref.name).toBe('nieuw.binnenzak')
    expect(await disk.files.get('nieuw.binnenzak')!.content.text()).toBe('{}')
  })

  it('een geweigerde permissie geeft PermissionError en schrijft niets', async () => {
    const disk = new FakeDisk()
    const c = createFileConnector({ window: disk.window() })
    const ref = await c.save('v1', { name: 'a.binnenzak' })
    disk.permission = 'prompt'
    disk.requestAnswer = 'denied'
    await expect(c.save('v2', { ref, ifMatch: ref.etag })).rejects.toBeInstanceOf(PermissionError)
    expect(await disk.files.get(ref.name)!.content.text()).toBe('v1')
  })

  it('vraagt de permissie alleen als die er nog niet is', async () => {
    const disk = new FakeDisk()
    const c = createFileConnector({ window: disk.window() })
    const ref = await c.save('v1', { name: 'a.binnenzak' })
    disk.permission = 'prompt'
    const r2 = await c.save('v2', { ref, ifMatch: ref.etag })
    expect(await disk.files.get(ref.name)!.content.text()).toBe('v2')
    expect(r2.etag).not.toBe(ref.etag)
  })

  it('een bestand dat elders gewijzigd werd, geeft ConflictError en wordt niet overschreven', async () => {
    const disk = new FakeDisk()
    const c = createFileConnector({ window: disk.window() })
    const ref = await c.save('v1', { name: 'a.binnenzak' })
    disk.write(ref.name, `elders ${MARKER_TEXT}`)
    const e = await c.save('v2', { ref, ifMatch: ref.etag }).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ConflictError)
    expect(await disk.files.get(ref.name)!.content.text()).toBe(`elders ${MARKER_TEXT}`)
  })

  it('een ref van een andere sessie (geen handle) geeft NotFoundError', async () => {
    const c = createFileConnector({ window: new FakeDisk().window() })
    const ref: DocumentRef = { connector: 'file', id: 'x', name: 'x', etag: '1:1' }
    await expect(c.save('x', { ref, ifMatch: ref.etag })).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('file: terugval (Safari, iOS, Firefox)', () => {
  it('save is een download met de voorgestelde naam en het juiste MIME-type; de URL wordt pas na een tick vrijgegeven', async () => {
    const b = new FakeBrowser()
    const c = createFileConnector({ window: b.window() })
    await c.save('{"a":1}', { name: 'Sam-gezinsplan.binnenzak' })
    expect(b.downloads).toHaveLength(1)
    expect(b.downloads[0].name).toBe('Sam-gezinsplan.binnenzak')
    expect(b.downloads[0].blob.type).toBe('application/vnd.binnenzak+json')
    expect(await b.downloads[0].blob.text()).toBe('{"a":1}')
    // Te vroeg vrijgeven kan een download op iOS breken.
    expect(b.revoked).toEqual([])
    b.flushTimers()
    expect(b.revoked).toEqual([b.downloads[0].url])
  })

  it('open via <input type=file> met de juiste accept en dezelfde groottecontrole', async () => {
    const b = new FakeBrowser()
    const c = createFileConnector({ window: b.window(), extraOpenTypes: { 'application/octet-stream': ['.gpl'] } })
    b.nextPick = new File(['oud'], 'plan.gpl', { lastModified: 5 })
    const { text, ref } = await c.open()
    expect(text).toBe('oud')
    expect(ref.etag).toBe('5:3')
    expect(b.inputs[0]).toEqual({ type: 'file', accept: '.binnenzak,.gpl' })

    const read = vi.fn()
    b.nextPick = { name: 'groot', size: READ_MAX_BYTES + 1, lastModified: 1, arrayBuffer: read, text: read } as unknown as File
    await expect(c.open()).rejects.toMatchObject({ code: 'te-groot' })
    expect(read).not.toHaveBeenCalled()
  })

  it('annuleren van de bestandskiezer geeft AbortError', async () => {
    const b = new FakeBrowser()
    const c = createFileConnector({ window: b.window() })
    b.nextPick = 'cancel'
    await expect(c.open()).rejects.toBeInstanceOf(AbortError)
  })

  it('open met een ref kan niet (een download heeft geen handle): NotFoundError', async () => {
    const c = createFileConnector({ window: new FakeBrowser().window() })
    const ref = await c.save('x', { name: 'a.binnenzak' })
    await expect(c.open(ref)).rejects.toBeInstanceOf(NotFoundError)
  })
})
