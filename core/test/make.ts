import { PDFDocument, StandardFonts, rgb, PDFName, PDFString, type PDFFont, type PDFPage } from '@cantoo/pdf-lib'
import type { RedactOptions } from '../src/index.ts'
import { look } from './reader.ts'

export interface Sheet {
  doc: PDFDocument
  page: PDFPage
  font: PDFFont
}
export async function sheet(size: [number, number] = [420, 300]): Promise<Sheet> {
  const doc = await PDFDocument.create()
  return { doc, page: doc.addPage(size), font: await doc.embedFont(StandardFonts.Helvetica) }
}
export const save = (doc: PDFDocument) => doc.save({ useObjectStreams: false })
export const black = rgb(0, 0, 0)

/** One line, with every word at a place of its own, as most programs write it. Justified lines end at the same place whatever they say. */
export function line(s: Sheet, text: string, x: number, y: number, size = 12, justify?: number): { word: string; x0: number; x1: number; y0: number; y1: number }[] {
  const words = text.split(' ')
  const widths = words.map((w) => s.font.widthOfTextAtSize(w, size))
  const space = justify ? (justify - widths.reduce((a, b) => a + b, 0)) / (words.length - 1) : s.font.widthOfTextAtSize(' ', size)
  return words.map((word, i) => {
    s.page.drawText(word, { x, y, size, font: s.font })
    const box = { word, x0: x, x1: x + widths[i]!, y0: y - 3, y1: y + 10 }
    x = box.x1 + space
    return box
  })
}

export const note = (s: Sheet, entries: Record<string, unknown>) => {
  const { context } = s.doc
  const ref = context.register(context.obj({ Type: 'Annot', ...entries } as never))
  const list = s.page.node.Annots() ?? context.obj([])
  list.push(ref)
  s.page.node.set(PDFName.of('Annots'), list)
  return ref
}
export const str = (t: string) => PDFString.of(t)

export const how = (bytes: Uint8Array, more: Partial<RedactOptions> = {}): RedactOptions => ({ close: true, notes: false, jpeg: null, photograph: async (i, b) => (await look(bytes, i, b)).png, ...more })
