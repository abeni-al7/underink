// A second reader, written by other people: the PDF reader of Firefox. What it can find, anyone can.

import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { Box, Look } from '../src/index.ts'

const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
const load = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), standardFontDataUrl: `${join(root, 'standard_fonts')}/`, verbosity: 0, disableFontFace: true, useSystemFonts: false }).promise

export async function textOf(bytes: Uint8Array): Promise<string[]> {
  const doc = await load(bytes)
  const out: string[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const { items } = await (await doc.getPage(i)).getTextContent()
    out.push(items.map((x) => ('str' in x ? x.str + (x.hasEOL ? '\n' : '') : '')).join(''))
  }
  return out
}

export async function look(bytes: Uint8Array, page = 0, black: readonly Box[] = []): Promise<Look & { png: Uint8Array }> {
  const doc = await load(bytes)
  const p = await doc.getPage(page + 1)
  const viewport = p.getViewport({ scale: 2, rotation: 0 })
  const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height))
  const context = canvas.getContext('2d')
  await p.render({ canvas: canvas as never, canvasContext: context as never, viewport }).promise
  context.fillStyle = '#000'
  for (const b of black) {
    const [x0, y0] = viewport.convertToViewportPoint(b.x0, b.y0) as [number, number]
    const [x1, y1] = viewport.convertToViewportPoint(b.x1, b.y1) as [number, number]
    context.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0))
  }
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  return { width: canvas.width, height: canvas.height, data, png: new Uint8Array(canvas.toBuffer('image/png')) }
}
