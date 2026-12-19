/// <reference lib="webworker" />
import { NeedsPassword, findPlaces, findingsOf, open, redact, saves, search, traces, whereStill, wordsOf, type Finding, type Jpeg, type Opened, type Page } from '@underink/core'
import { emOf } from '@underink/core'
import type { Answers, Ask, Checked, Found, FromWorker, PageInfo, ToWorker } from './protocol.ts'

const self = globalThis as unknown as DedicatedWorkerGlobalScope
const say = (m: FromWorker, move: Transferable[] = []) => self.postMessage(m, move)

let file: (Opened & { password?: string }) | null = null
let copy: Opened | null = null
let photos = 0
const waiting = new Map<number, (b: Uint8Array | null) => void>()

const infoOf = (p: Page): PageInfo => {
  let line = 0
  let last: { y: number; em: number } | null = null
  return {
    view: p.view,
    words: wordsOf(p.glyphs).map((w) => {
      const g = w.glyphs[0]!
      if (last && Math.abs(g.y - last.y) > 0.5 * last.em) line++
      last = { y: g.y, em: emOf(g) }
      return { text: w.text, box: w.box, line }
    }),
  }
}
const plain = (f: Finding, i: number): Found => ({ id: `f${f.page}-${i}`, page: f.page, why: f.why, text: f.text, box: f.box, region: f.region, unread: f.unread })

const jpeg: Jpeg = {
  async read(bytes) {
    try {
      const image = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/jpeg' }), { colorSpaceConversion: 'none', imageOrientation: 'none' as ImageOrientation })
      const c = new OffscreenCanvas(image.width, image.height)
      const g = c.getContext('2d', { willReadFrequently: true })!
      g.drawImage(image, 0, 0)
      const { data, width, height } = g.getImageData(0, 0, image.width, image.height)
      image.close()
      return { data, width, height }
    } catch {
      return null
    }
  },
  async write(r) {
    const c = new OffscreenCanvas(r.width, r.height)
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(r.data), r.width, r.height), 0, 0)
    return new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 })).arrayBuffer())
  },
}

const need = () => {
  if (!file) throw new Error('No file is open.')
  return file
}

async function answer(m: Ask): Promise<Answers[Ask['do']]> {
  switch (m.do) {
    case 'open':
      try {
        copy = null
        const opened = await open(m.bytes, m.password)
        file = { ...opened, ...(m.password !== undefined && { password: m.password }) }
        return { pages: file.pages.map(infoOf), locked: file.locked }
      } catch (e) {
        if (e instanceof NeedsPassword) return { password: true }
        throw e
      }
    case 'look':
      return findingsOf(need().pages[m.page]!, m.page, m.look).map(plain)
    case 'relook':
      return copy ? findingsOf(copy.pages[m.page]!, m.page, m.look).map(plain) : []
    case 'places':
      return findPlaces(need())
    case 'search':
      return search(need().pages, m.what)
    case 'redact': {
      const { bytes, password } = need()
      const photograph = (page: number, black: readonly { x0: number; y0: number; x1: number; y1: number }[]) =>
        new Promise<Uint8Array>((done, fail) => {
          const photo = ++photos
          waiting.set(photo, (b) => (b ? done(b) : fail(new Error('A page could not be drawn.'))))
          say({ photo, page, black: [...black] })
        })
      const r = await redact(bytes, new Map(m.regions), { close: m.close, notes: m.notes, jpeg, photograph }, password)
      copy = await open(r.bytes)
      const still = whereStill(copy.pages, r.words, m.phrases)
      const checked: Checked = { ...r, still, traces: traces(copy.doc, r.words), saves: saves(r.bytes).length, places: await findPlaces(copy) }
      return checked
    }
  }
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data
  if ('photo' in m) {
    waiting.get(m.photo)?.(m.bytes)
    waiting.delete(m.photo)
    return
  }
  try {
    say({ id: m.id, ok: true, value: await answer(m) })
  } catch (x) {
    say({ id: m.id, ok: false, error: x instanceof Error ? x.message : String(x) })
  }
}
