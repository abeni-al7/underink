// The second reader: the one that Firefox uses. It draws the pages, and it reads the copy without knowing what was cut.

import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { Box, Look } from '@underink/core'

GlobalWorkerOptions.workerSrc = workerUrl

export type Reader = PDFDocumentProxy
const base = new URL('pdfjs/', document.baseURI).href
export const read = (bytes: Uint8Array, password?: string): Promise<Reader> =>
  getDocument({ data: bytes.slice(), cMapUrl: `${base}cmaps/`, standardFontDataUrl: `${base}standard_fonts/`, wasmUrl: `${base}wasm/`, iccUrl: `${base}iccs/`, isEvalSupported: false, ...(password !== undefined && { password }) } as Parameters<typeof getDocument>[0]).promise

/** Scale at which a page is drawn to be judged or kept as a picture: two pixels for a unit, less on very large pages. */
const scaleFor = (p: PDFPageProxy, wanted: number) => {
  const v = p.getViewport({ scale: 1, rotation: 0 })
  return Math.min(wanted, 5000 / Math.max(v.width, v.height))
}

async function draw(doc: Reader, page: number, wanted: number, black: readonly Box[] = []): Promise<HTMLCanvasElement> {
  const p = await doc.getPage(page + 1)
  const viewport = p.getViewport({ scale: scaleFor(p, wanted), rotation: 0 })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  await p.render({ canvas, viewport }).promise
  const g = canvas.getContext('2d')!
  g.fillStyle = '#000'
  for (const b of black) {
    const [x0, y0] = viewport.convertToViewportPoint(b.x0, b.y0) as [number, number]
    const [x1, y1] = viewport.convertToViewportPoint(b.x1, b.y1) as [number, number]
    g.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0))
  }
  return canvas
}

export async function lookAt(doc: Reader, page: number): Promise<Look> {
  const c = await draw(doc, page, 2)
  const { data, width, height } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
  return { data, width, height }
}

/** A page as a picture with parts painted black, for pages that cannot be cut. */
export async function photograph(doc: Reader, page: number, black: readonly Box[]): Promise<Uint8Array> {
  const c = await draw(doc, page, 200 / 72, black)
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', 0.9))
  if (!blob) throw new Error('A page could not be drawn.')
  return new Uint8Array(await blob.arrayBuffer())
}

/** Letters that this reader finds under the bars of a page, and the whole text of it. */
export async function under(doc: Reader, page: number, bars: readonly Box[]): Promise<string[]> {
  const p = await doc.getPage(page + 1)
  const { items } = await p.getTextContent()
  return items.flatMap((i) => {
    if (!('str' in i) || !i.str.trim()) return []
    const [a, b, , , x, y] = i.transform as number[]
    const level = Math.abs(b!) < 1e-3 * Math.abs(a!)
    const box = level ? { x0: x!, x1: x! + i.width, y0: y! + 1, y1: y! + i.height * 0.5 } : { x0: x! - 0.5, x1: x! + 0.5, y0: y! - 0.5, y1: y! + 0.5 }
    return bars.some((r) => Math.min(box.x1, r.x1) - Math.max(box.x0, r.x0) > 1.5 && Math.min(box.y1, r.y1) - Math.max(box.y0, r.y0) > 1) ? [i.str] : []
  })
}
