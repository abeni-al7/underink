// The whole way: open a file, say what it gives away, cut, save.

import { EncryptedPDFError, PDFDocument, type PDFDict, type PDFRef } from '@cantoo/pdf-lib'
import { cutPage, drawBars, openStates } from './cut.ts'
import { cleanFile, cleanFonts, cleanNotes, codesOf, placesOf, scrub, sweep, type Place } from './file.ts'
import { hiddenIn, type Hidden, type Look } from './find.ts'
import type { Font } from './fonts.ts'
import { N } from './pdf.ts'
import { blackenPicture, type Jpeg } from './pixels.ts'
import { readPage, sizeOf, common, type Box, type Page } from './walk.ts'
import { bare, emOf, joined, within, wordsOf } from './words.ts'

export interface Opened {
  doc: PDFDocument
  bytes: Uint8Array
  pages: Page[]
  fonts: Map<PDFDict, Font>
  locked: boolean
}

export class NeedsPassword extends Error {}

export async function open(bytes: Uint8Array, password?: string): Promise<Opened> {
  let locked = false
  const load = async () => {
    try {
      return await PDFDocument.load(bytes, { updateMetadata: false, ...(password !== undefined && { password }) })
    } catch (e) {
      if (!(e instanceof EncryptedPDFError) && !/password|encrypt/i.test(String(e))) throw e
      locked = true
      // Many files are locked without a password, only to forbid printing or copying.
      try {
        return await PDFDocument.load(bytes, { updateMetadata: false, password: password ?? '' })
      } catch {
        throw new NeedsPassword()
      }
    }
  }
  const doc = await load()
  const fonts = new Map<PDFDict, Font>()
  return { doc, bytes, pages: doc.getPages().map((p) => readPage(doc, p, fonts)), fonts, locked }
}

export interface Finding extends Hidden {
  page: number
  /** What has to be cut to get rid of it: the words and the bar that lies on them. */
  region: Box
}

/** Looks at one page. The picture of it has to come from a real reader. */
export function findingsOf(page: Page, index: number, look: Look | null): Finding[] {
  return hiddenIn(page, look).flatMap((h) => {
    // One region for each line, so that a bar over the end of one line and the start of the next does not take what is between them.
    const lines: (typeof h.words)[] = []
    for (const w of h.words) {
      const last = lines.at(-1)
      if (last && Math.abs(last[0]!.glyphs[0]!.y - w.glyphs[0]!.y) < 0.5 * emOf(w.glyphs[0]!)) last.push(w)
      else lines.push([w])
    }
    return lines.map((words) => {
      const box = joined(words.map((w) => w.box))
      const em = emOf(words[0]!.glyphs[0]!)
      const bar = page.items.find((i) => i.kind === 'fill' && i.straight && i.colour && Math.max(...i.colour) < 0.6 && i.box.y1 - i.box.y0 < 2.2 * em && within(box, i.box) > 0.6)
      return { ...h, text: words.map((w) => w.text).join(' '), words, box, unread: words.flatMap((w) => w.glyphs).filter((g) => !g.text).length, page: index, region: bar ? joined([box, bar.box]) : box }
    })
  })
}

export const findPlaces = (o: Opened): Promise<Place[]> => placesOf(o.doc, o.bytes)

export interface Hit {
  page: number
  boxes: Box[]
  text: string
  /** It stands at the beginning of a word, not in the middle of one. */
  starts: boolean
}

/** Where a name or number stands, on all pages. Finds it across spaces and line ends as well. */
export function search(pages: readonly Page[], what: string): Hit[] {
  const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  const want = fold(what).trim().split(/\s+/).filter(Boolean)
  if (!want.length) return []
  const out: Hit[] = []
  pages.forEach((p, page) => {
    const words = wordsOf(p.glyphs)
    // One long string, with the place of each letter kept beside it.
    let text = ''
    const from: { w: number; g: number }[] = []
    words.forEach((w, wi) => {
      w.glyphs.forEach((g, gi) => {
        for (const _ of fold(g.text)) from.push({ w: wi, g: gi })
        text += fold(g.text)
      })
      text += ' '
      from.push({ w: wi, g: -1 })
    })
    const needle = want.join(' ')
    for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
      const hits = from.slice(at, at + needle.length).filter((x) => x.g >= 0)
      const byLine: Box[][] = []
      let y = Number.NaN
      for (const h of hits) {
        const g = words[h.w]!.glyphs[h.g]!
        if (byLine.length && Math.abs(g.y - y) < 0.4 * emOf(g)) byLine.at(-1)!.push(g.box)
        else byLine.push([g.box])
        y = g.y
      }
      out.push({ page, starts: !/[\p{L}\p{N}]/u.test(text[at - 1] ?? ''), boxes: byLine.map(joined), text: text.slice(at, at + needle.length) })
    }
  })
  return out
}

export interface RedactOptions {
  /** Every bar gets one width and the line closes up behind it. */
  close: boolean
  /** All notes go, not only the ones under a bar. */
  notes: boolean
  jpeg: Jpeg | null
  /** A picture of a page with parts of it painted black, for pages that cannot be cut. PNG or JPEG. */
  photograph(page: number, black: readonly Box[]): Promise<Uint8Array>
}

export interface PageReport {
  page: number
  letters: number
  pictures: number
  shapes: number
  bars: Box[]
  /** Lines whose gap still has its old width. */
  kept: number
  /** Set when the page had to become a picture, with the reasons. */
  pictured: string[]
}
export interface Redacted {
  bytes: Uint8Array
  pages: PageReport[]
  /** The words that were cut. Only for checking and for showing to the person who cut them. */
  words: string[]
  /** Notes, links and fields that went with them. */
  notes: number
  /** Letters that only the cut words had, and that a font in the file still holds an outline for. */
  letters: string[]
  swept: number
}

/** What each note of a page paints, by its place in the list of notes. */
function drawnBy(page: Page): Map<number, Box[]> {
  const out = new Map<number, Box[]>()
  for (const i of page.items) {
    const note = (i.kind === 'glyph' ? i.show.sheet : i.sheet).note
    if (note !== undefined) out.set(note, [...(out.get(note) ?? []), i.box])
  }
  return out
}

/** Makes a new file without the regions. The document that was opened stays as it is. */
export async function redact(bytes: Uint8Array, regions: ReadonlyMap<number, readonly Box[]>, options: RedactOptions, password?: string): Promise<Redacted> {
  const { doc, pages, fonts } = await open(bytes, password)
  const before = codesOf(pages, fonts)
  const list = doc.getPages()
  const out: PageReport[] = []
  const words = new Set<string>()
  const add = (w: string) => bare(w) && words.add(bare(w))
  const cutPages = new Set<PDFRef>()
  let notes = 0

  for (const [index, wanted] of [...regions].sort((a, b) => a[0] - b[0])) {
    const page = list[index]
    const read = pages[index]
    if (!page || !read || !wanted.length) continue
    cutPages.add(page.ref)
    const seen = read.glyphs.filter((g) => wanted.some((r) => sizeOf(common(g.box, r)) > 0.3 * sizeOf(g.box)))
    for (const w of wordsOf(seen)) add(w.text)
    const report = await cutPage(doc, page, read, wanted, { close: options.close }, (s, parts) => blackenPicture(doc.context, s, parts, options.jpeg))
    for (const w of report.gone) add(w)
    const pictured = [...new Set(report.giveUp)]
    if (pictured.length) {
      const photo = await options.photograph(index, wanted)
      const image = photo[0] === 0x89 ? await doc.embedPng(photo) : await doc.embedJpg(photo)
      const { view } = read
      const resources = doc.context.obj({ XObject: { Page: image.ref } })
      const text = `q ${view.x1 - view.x0} 0 0 ${view.y1 - view.y0} ${view.x0} ${view.y0} cm /Page Do Q`
      page.node.set(N('Resources'), resources)
      page.node.set(N('Contents'), doc.context.register(doc.context.stream(text)))
      notes += cleanNotes(doc, page, [{ x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 }], false, true)
    } else {
      notes += cleanNotes(doc, page, wanted, options.close, options.notes, drawnBy(read))
      drawBars(doc, page, report.bars, openStates(read.sheet))
    }
    out.push({ page: index, letters: report.letters, pictures: report.pictures, shapes: report.shapes, bars: pictured.length ? [...wanted] : report.bars, kept: report.kept, pictured })
  }
  if (options.notes) list.forEach((p, i) => regions.has(i) || (notes += cleanNotes(doc, p, [], false, true)))

  const all = [...words].filter((w) => w.replace(/[^\p{L}\p{N}]/gu, '').length > 2)
  notes += cleanFile(doc, all, cutPages)
  // Pictures are written into the document only now, and only then can be seen what nobody points to any more.
  await doc.flush()
  const letters = cleanFonts(doc, before)
  scrub(doc, all)
  const swept = sweep(doc)
  const saved = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false })
  return { bytes: saved, pages: out, words: [...words], notes, letters, swept }
}

/** Pages of the new file on which a cut name can still be read, because nobody marked it there: whole names first, then their parts where they stand alone. */
export function whereStill(pages: readonly Page[], words: readonly string[], phrases: readonly string[]): { word: string; pages: number[] }[] {
  const taken = new Map<number, Box[]>()
  const out: { word: string; pages: number[] }[] = []
  const list = [...new Set([...phrases.map(bare).filter((p) => p.includes(' ')).sort((a, b) => b.length - a.length), ...words])]
  for (const word of list) {
    if (!/[\p{L}\p{N}]{3}/u.test(word)) continue
    const on = new Set<number>()
    for (const h of search(pages, word)) {
      if (!h.starts) continue
      const mine = taken.get(h.page) ?? []
      if (h.boxes.every((b) => mine.some((t) => within(b, t) > 0.9))) continue
      on.add(h.page)
      taken.set(h.page, [...mine, ...h.boxes])
    }
    if (on.size) out.push({ word, pages: [...on] })
  }
  return out
}
