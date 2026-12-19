// Plays the drawing commands of a page and notes what lands where: every letter, every filled shape and every picture, in the order of painting.

import { PDFDict, PDFRef, PDFStream, type PDFDocument, type PDFPage } from '@cantoo/pdf-lib'
import { fontOf, type Code, type Font } from './fonts.ts'
import { bytesOf, contentOf, dictOf, get, getDict, listOf, nameOf, numberOf, numbersOf, N } from './pdf.ts'
import { isBytes, isName, num, readOps, type Arg, type Dict, type Op } from './tokens.ts'

export type Matrix = readonly [number, number, number, number, number, number]
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** m first, then n. */
export const mul = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]]
export const put = (m: Matrix, x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] })
export const invert = (m: Matrix): Matrix | null => {
  const d = m[0] * m[3] - m[1] * m[2]
  if (Math.abs(d) < 1e-12) return null
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]
}
const ONE: Matrix = [1, 0, 0, 1, 0, 0]
export const boxOf = (pts: readonly { x: number; y: number }[]): Box => ({ x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) })
export const common = (a: Box, b: Box): Box => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) })
export const sizeOf = (b: Box): number => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0)

/** One stream of commands: the page itself, or something drawn by it that has a stream of its own. */
export interface Sheet {
  ops: Op[]
  bytes: Uint8Array
  resources: PDFDict | undefined
  /** The stream it comes from. Undefined for the page. */
  form?: PDFStream
  /** Where it was drawn: the command in the sheet above. */
  from?: { sheet: Sheet; op: number; name: string }
  /** The note whose look this is, as its place in the list of the page. */
  note?: number
}

/** Red, green and blue from 0 to 1. Null for patterns and shades. */
export type Colour = readonly [number, number, number] | null

/** The settings under which a text command ran. */
export interface Show {
  sheet: Sheet
  op: number
  font: Font
  fontName: string
  size: number
  /** Space after each letter, after each space, and the width of letters as a part of the usual. */
  letter: number
  word: number
  wide: number
  rise: number
  mode: number
  colour: Colour
  /** The commands that set the colour, as they stand in the file. */
  paint: string
  matrix: Matrix
  ctm: Matrix
  clip: Box
}

export interface Glyph extends Code {
  kind: 'glyph'
  z: number
  show: Show
  /** Which string of a TJ list, and which byte of it. */
  part: number
  at: number
  x: number
  y: number
  /** Where the next letter would begin without any extra space. */
  ex: number
  ey: number
  box: Box
}
/** One piece of a drawn path: the commands that build it, and the one that paints the whole path. */
export interface Path {
  from: number
  to: number
  paint: number
  /** The path is also used to limit what is drawn next. */
  clips: boolean
}
export interface Fill {
  kind: 'fill'
  z: number
  sheet: Sheet
  path: Path
  box: Box
  /** A rectangle that lies straight. Anything else may not cover all of its box. */
  straight: boolean
  /** Few corners and no curves: the rest of such a shape says nothing about what is cut from it. */
  simple: boolean
  colour: Colour
  alpha: number
}
export interface Line {
  kind: 'line'
  z: number
  sheet: Sheet
  path: Path
  box: Box
  simple: boolean
}
export interface Picture {
  kind: 'picture'
  z: number
  sheet: Sheet
  op: number
  name: string
  stream?: PDFStream
  matrix: Matrix
  box: Box
  /** It may let through what is under it. */
  clear: boolean
}
export type Item = Glyph | Fill | Line | Picture

export interface Page {
  items: Item[]
  glyphs: Glyph[]
  /** What can be seen of the page, in its own units. */
  view: Box
  turn: number
  sheet: Sheet
  /** Reasons why the commands of this page cannot be trusted to have been understood. */
  strange: Set<string>
}

interface State {
  ctm: Matrix
  fill: Colour
  stroke: Colour
  fillSpace: string
  strokeSpace: string
  alpha: number
  font: { font: Font; name: string } | null
  size: number
  letter: number
  word: number
  wide: number
  leading: number
  rise: number
  mode: number
  clip: Box
  width: number
  paint: string
}

const colourOf = (v: readonly number[], space: string): Colour => {
  if (space === 'tint') return [1 - (v[0] ?? 0), 1 - (v[0] ?? 0), 1 - (v[0] ?? 0)]
  if (space === 'other') return null
  if (v.length === 1) return [v[0]!, v[0]!, v[0]!]
  if (v.length === 3) return [v[0]!, v[1]!, v[2]!]
  if (v.length === 4) return [(1 - v[0]!) * (1 - v[3]!), (1 - v[1]!) * (1 - v[3]!), (1 - v[2]!) * (1 - v[3]!)]
  return null
}
const latin = (b: Uint8Array) => String.fromCharCode(...b)
const matrixOf = (a: readonly number[]): Matrix => (a.length === 6 ? (a as unknown as Matrix) : ONE)
const boxFrom = (a: readonly number[]): Box => ({ x0: Math.min(a[0]!, a[2]!), y0: Math.min(a[1]!, a[3]!), x1: Math.max(a[0]!, a[2]!), y1: Math.max(a[1]!, a[3]!) })
const moved = (b: Box, m: Matrix) => boxOf([put(m, b.x0, b.y0), put(m, b.x1, b.y0), put(m, b.x0, b.y1), put(m, b.x1, b.y1)])

export class Walker {
  readonly items: Item[] = []
  readonly strange = new Set<string>()
  #fonts: Map<PDFDict, Font>
  #z = 0
  #forms = new Map<PDFStream, { bytes: Uint8Array; ops: Op[] }>()
  /** A small file can draw itself inside of itself so often that it would never end. */
  #left = 4_000_000
  constructor(fonts: Map<PDFDict, Font>) {
    this.#fonts = fonts
  }

  #spaceKind(res: PDFDict | undefined, name: string): string {
    if (/^(DeviceGray|DeviceRGB|DeviceCMYK|G|RGB|CMYK|CalGray|CalRGB)$/.test(name)) return 'plain'
    const own = getDict(res, 'ColorSpace')
    const s = get(own, name)
    const kind = nameOf(s) ?? nameOf(listOf(s)[0])
    if (kind === 'Separation' && /black|all/i.test(nameOf(listOf(s)[1]) ?? '')) return 'tint'
    return kind && /^(DeviceGray|DeviceRGB|DeviceCMYK|CalGray|CalRGB|ICCBased)$/.test(kind) ? 'plain' : 'other'
  }

  run(sheet: Sheet, ctm: Matrix, clip: Box, depth = 0, start?: Partial<State>): void {
    if (depth > 12) {
      this.strange.add('drawings inside drawings, too deep to follow')
      return
    }
    this.#left -= sheet.ops.length + (sheet.form ? 400 : 0)
    if (this.#left < 0) {
      this.strange.add('more drawing commands than can be followed')
      return
    }
    const res = sheet.resources
    let s: State = { ctm, fill: [0, 0, 0], stroke: [0, 0, 0], fillSpace: 'plain', strokeSpace: 'plain', alpha: 1, font: null, size: 0, letter: 0, word: 0, wide: 1, leading: 0, rise: 0, mode: 0, width: 1, paint: '0 g', ...start, clip }
    const stack: State[] = []
    let tm: Matrix = ONE
    let tlm: Matrix = ONE
    // The path that is being built, as separate pieces.
    let pieces: { pts: { x: number; y: number }[]; curved: boolean; from: number; to: number }[] = []
    let clipNext = false
    const point = (i: number, x: number, y: number, curved = false) => {
      const p = pieces.at(-1)
      const q = put(s.ctm, x, y)
      if (!p) pieces.push({ pts: [q], curved, from: i, to: i })
      else {
        p.pts.push(q)
        p.curved ||= curved
        p.to = i
      }
    }
    const straight = (p: (typeof pieces)[number]) => {
      const pts = p.pts.filter((q, i) => i === 0 || Math.hypot(q.x - p.pts[i - 1]!.x, q.y - p.pts[i - 1]!.y) > 1e-3)
      if (p.curved || pts.length < 4 || pts.length > 6) return false
      const b = boxOf(pts)
      return pts.every((q) => (Math.abs(q.x - b.x0) < 0.02 || Math.abs(q.x - b.x1) < 0.02) && (Math.abs(q.y - b.y0) < 0.02 || Math.abs(q.y - b.y1) < 0.02))
    }
    const paint = (i: number, fills: boolean, strokes: boolean) => {
      for (const p of pieces) {
        const simple = !p.curved && p.pts.length < 7
        const path: Path = { from: p.from, to: p.to, paint: i, clips: clipNext }
        const all = boxOf(p.pts)
        if (strokes) {
          const w = (s.width * Math.sqrt(Math.abs(s.ctm[0] * s.ctm[3] - s.ctm[1] * s.ctm[2]))) / 2
          const box = common({ x0: all.x0 - w, y0: all.y0 - w, x1: all.x1 + w, y1: all.y1 + w }, s.clip)
          // A very thick line is how some programs paint a bar.
          const bar = p.pts.length === 2 && w > 2 && (all.x1 - all.x0 < 0.5 || all.y1 - all.y0 < 0.5)
          if (bar) this.items.push({ kind: 'fill', z: this.#z++, sheet, path, box: all.y1 - all.y0 < 0.5 ? { ...box, x0: all.x0, x1: all.x1 } : { ...box, y0: all.y0, y1: all.y1 }, straight: true, simple, colour: s.stroke, alpha: s.alpha })
          else if (sizeOf(box) > 0 && !fills) this.items.push({ kind: 'line', z: this.#z++, sheet, path, box, simple })
        }
        if (fills) {
          const box = common(all, s.clip)
          if (sizeOf(box) > 0) this.items.push({ kind: 'fill', z: this.#z++, sheet, path, box, straight: straight(p), simple, colour: s.fill, alpha: s.alpha })
        }
      }
    }
    const endPath = () => {
      if (clipNext && pieces.length) s.clip = common(s.clip, boxOf(pieces.flatMap((p) => p.pts)))
      clipNext = false
      pieces = []
    }
    const show = (i: number, list: readonly Arg[]) => {
      if (!s.font) return
      const { font, name } = s.font
      if (font.strange) this.strange.add(`the font ${font.name} is coded in a way that is not understood here`)
      const how: Show = { sheet, op: i, font, fontName: name, size: s.size, letter: s.letter, word: s.word, wide: s.wide, rise: s.rise, mode: s.mode, colour: s.fill, paint: s.paint, matrix: tm, ctm: s.ctm, clip: s.clip }
      list.forEach((a, part) => {
        if (typeof a === 'number') {
          tm = mul([1, 0, 0, 1, (-a / 1000) * s.size * s.wide, 0], tm)
          return
        }
        if (!isBytes(a)) return
        let at = 0
        for (const c of font.read(a)) {
          const m = mul(tm, s.ctm)
          const w = c.width * s.size * s.wide
          const o = put(m, 0, s.rise)
          const e = put(m, w, s.rise)
          const box = boxOf([put(m, 0, s.rise + font.descent * s.size), put(m, w, s.rise + font.descent * s.size), put(m, 0, s.rise + font.ascent * s.size), put(m, w, s.rise + font.ascent * s.size)])
          this.items.push({ ...c, kind: 'glyph', z: this.#z++, show: how, part, at, x: o.x, y: o.y, ex: e.x, ey: e.y, box })
          at += c.size
          tm = mul([1, 0, 0, 1, (c.width * s.size + s.letter + (c.size === 1 && c.code === 32 ? s.word : 0)) * s.wide, 0], tm)
        }
      })
    }
    const raw = (i: number) => latin(sheet.bytes.subarray(sheet.ops[i]!.from, sheet.ops[i]!.to))
    const nextLine = (x: number, y: number) => {
      tlm = mul([1, 0, 0, 1, x, y], tlm)
      tm = tlm
    }

    sheet.ops.forEach(({ op, args }, i) => {
      const n = (k: number) => num(args[k])
      switch (op) {
        case 'q':
          stack.push({ ...s })
          break
        case 'Q':
          s = stack.pop() ?? s
          break
        case 'cm':
          s.ctm = mul([n(0), n(1), n(2), n(3), n(4), n(5)], s.ctm)
          break
        case 'w':
          s.width = n(0)
          break
        case 'gs': {
          const g = getDict(getDict(res, 'ExtGState'), isName(args[0]) ? args[0].name : '')
          s.alpha = numberOf(get(g, 'ca')) ?? s.alpha
          const f = listOf(get(g, 'Font'))
          const d = dictOf(f[0])
          if (d) {
            s.font = { font: this.#font(d), name: '' }
            s.size = numberOf(f[1]) ?? s.size
          }
          const mask = get(g, 'SMask')
          if (mask && nameOf(mask) !== 'None') s.alpha = Math.min(s.alpha, 0.5)
          if (['Multiply', 'Screen', 'Darken', 'Lighten', 'Difference', 'Exclusion'].includes(nameOf(get(g, 'BM')) ?? '') && nameOf(get(g, 'BM')) !== 'Multiply') s.alpha = Math.min(s.alpha, 0.5)
          break
        }
        case 'g':
        case 'rg':
        case 'k':
          s.fillSpace = 'plain'
          s.fill = colourOf(args.map(num), 'plain')
          s.paint = raw(i)
          break
        case 'G':
        case 'RG':
        case 'K':
          s.strokeSpace = 'plain'
          s.stroke = colourOf(args.map(num), 'plain')
          break
        case 'cs':
          s.fillSpace = this.#spaceKind(res, isName(args[0]) ? args[0].name : '')
          s.fill = s.fillSpace === 'other' ? null : [0, 0, 0]
          s.paint = raw(i)
          break
        case 'CS':
          s.strokeSpace = this.#spaceKind(res, isName(args[0]) ? args[0].name : '')
          s.stroke = s.strokeSpace === 'other' ? null : [0, 0, 0]
          break
        case 'sc':
        case 'scn':
          s.fill = args.some((a) => isName(a)) ? null : colourOf(args.map(num), s.fillSpace)
          s.paint = `${s.paint.split('\n')[0]}\n${raw(i)}`
          break
        case 'SC':
        case 'SCN':
          s.stroke = args.some((a) => isName(a)) ? null : colourOf(args.map(num), s.strokeSpace)
          break
        case 'm':
          pieces.push({ pts: [], curved: false, from: i, to: i })
          point(i, n(0), n(1))
          break
        case 'l':
          point(i, n(0), n(1))
          break
        case 'c':
          point(i, n(0), n(1), true)
          point(i, n(2), n(3), true)
          point(i, n(4), n(5), true)
          break
        case 'v':
        case 'y':
          point(i, n(0), n(1), true)
          point(i, n(2), n(3), true)
          break
        case 're':
          pieces.push({ pts: [], curved: false, from: i, to: i })
          point(i, n(0), n(1))
          point(i, n(0) + n(2), n(1))
          point(i, n(0) + n(2), n(1) + n(3))
          point(i, n(0), n(1) + n(3))
          break
        case 'h':
          if (pieces.length) pieces.at(-1)!.to = i
          break
        case 'W':
        case 'W*':
          clipNext = true
          break
        case 'S':
        case 's':
          paint(i, false, true)
          endPath()
          break
        case 'f':
        case 'F':
        case 'f*':
          paint(i, true, false)
          endPath()
          break
        case 'B':
        case 'B*':
        case 'b':
        case 'b*':
          paint(i, true, true)
          endPath()
          break
        case 'n':
          endPath()
          break
        case 'sh':
          this.items.push({ kind: 'fill', z: this.#z++, sheet, path: { from: i, to: i, paint: i, clips: false }, box: s.clip, straight: false, simple: true, colour: null, alpha: s.alpha })
          break
        case 'BT':
          tm = tlm = ONE
          break
        case 'Tf': {
          const name = isName(args[0]) ? args[0].name : ''
          const d = getDict(getDict(res, 'Font'), name)
          s.font = d ? { font: this.#font(d), name } : null
          s.size = n(1)
          break
        }
        case 'Tc':
          s.letter = n(0)
          break
        case 'Tw':
          s.word = n(0)
          break
        case 'Tz':
          s.wide = n(0) / 100
          break
        case 'TL':
          s.leading = n(0)
          break
        case 'Ts':
          s.rise = n(0)
          break
        case 'Tr':
          s.mode = n(0)
          break
        case 'Td':
          nextLine(n(0), n(1))
          break
        case 'TD':
          s.leading = -n(1)
          nextLine(n(0), n(1))
          break
        case 'Tm':
          tm = tlm = [n(0), n(1), n(2), n(3), n(4), n(5)]
          break
        case 'T*':
          nextLine(0, -s.leading)
          break
        case 'Tj':
          show(i, args)
          break
        case 'TJ':
          show(i, Array.isArray(args[0]) ? args[0] : [])
          break
        case "'":
          nextLine(0, -s.leading)
          show(i, args)
          break
        case '"':
          s.word = n(0)
          s.letter = n(1)
          nextLine(0, -s.leading)
          show(i, args.slice(2))
          break
        case 'BI': {
          const d = args[0] as Dict
          this.items.push({ kind: 'picture', z: this.#z++, sheet, op: i, name: '', matrix: s.ctm, box: common(moved({ x0: 0, y0: 0, x1: 1, y1: 1 }, s.ctm), s.clip), clear: s.alpha < 1 || d.get('IM') === true || d.get('ImageMask') === true })
          break
        }
        case 'Do': {
          const name = isName(args[0]) ? args[0].name : ''
          const x = get(getDict(res, 'XObject'), name)
          if (!(x instanceof PDFStream)) break
          const kind = nameOf(get(x.dict, 'Subtype'))
          if (kind === 'Image') {
            const clear = s.alpha < 1 || !!get(x.dict, 'SMask') || !!get(x.dict, 'Mask') || String(get(x.dict, 'ImageMask')) === 'true'
            this.items.push({ kind: 'picture', z: this.#z++, sheet, op: i, name, stream: x, matrix: s.ctm, box: common(moved({ x0: 0, y0: 0, x1: 1, y1: 1 }, s.ctm), s.clip), clear })
          } else if (kind === 'Form') this.form(x, s.ctm, s.clip, res, depth, { fill: s.fill, stroke: s.stroke, alpha: s.alpha, width: s.width }, { sheet, op: i, name })
          break
        }
        default:
          break
      }
    })
  }

  form(x: PDFStream, ctm: Matrix, clip: Box, outer: PDFDict | undefined, depth: number, start?: Partial<State>, from?: Sheet['from'], note?: number): void {
    if (this.#left < 0) return
    let read = this.#forms.get(x)
    if (!read) {
      const bytes = bytesOf(x)
      if (!bytes) {
        this.strange.add('a drawing inside of the page could not be unpacked')
        return
      }
      this.#forms.set(x, (read = { bytes, ops: readOps(bytes) }))
    }
    const m = mul(matrixOf(numbersOf(get(x.dict, 'Matrix'))), ctm)
    const b = numbersOf(get(x.dict, 'BBox'))
    this.run({ ...read, resources: getDict(x.dict, 'Resources') ?? outer, form: x, ...(from && { from }), ...((note ?? from?.sheet.note) !== undefined && { note: note ?? from!.sheet.note! }) }, m, b.length === 4 ? common(clip, moved(boxFrom(b), m)) : clip, depth + 1, start)
  }

  #font(d: PDFDict): Font {
    let f = this.#fonts.get(d)
    if (!f) this.#fonts.set(d, (f = fontOf(d)))
    return f
  }
}

/** How the look of a note is laid into its place on the page. */
export function noteMatrix(look: PDFStream, rect: Box): Matrix {
  const b = numbersOf(get(look.dict, 'BBox'))
  if (b.length !== 4) return ONE
  const t = moved(boxFrom(b), matrixOf(numbersOf(get(look.dict, 'Matrix'))))
  const [w, h] = [t.x1 - t.x0, t.y1 - t.y0]
  const [sx, sy] = [w ? (rect.x1 - rect.x0) / w : 1, h ? (rect.y1 - rect.y0) / h : 1]
  return [sx, 0, 0, sy, rect.x0 - t.x0 * sx, rect.y0 - t.y0 * sy]
}

/** The look of a note as it is shown when nobody touches it. */
export function lookOf(note: PDFDict): PDFStream | undefined {
  const normal = get(getDict(note, 'AP'), 'N')
  if (normal instanceof PDFStream) return normal
  const state = get(normal instanceof PDFDict ? normal : undefined, nameOf(get(note, 'AS')) ?? 'Off')
  return state instanceof PDFStream ? state : undefined
}
export const rectOf = (note: PDFDict): Box => {
  const r = numbersOf(get(note, 'Rect'))
  return r.length === 4 ? boxFrom(r) : { x0: 0, y0: 0, x1: 0, y1: 0 }
}
export const isHiddenNote = (note: PDFDict): boolean => ((numberOf(get(note, 'F')) ?? 0) & (2 | 32)) !== 0

export function readPage(doc: PDFDocument, page: PDFPage, fonts = new Map<PDFDict, Font>()): Page {
  const walker = new Walker(fonts)
  const { bytes, broken } = contentOf(doc.context, page.node.get(N('Contents')) instanceof PDFRef ? doc.context.lookup(page.node.get(N('Contents')) as PDFRef) : page.node.get(N('Contents')))
  if (broken) walker.strange.add('a part of this page could not be unpacked')
  const sheet: Sheet = { ops: readOps(bytes), bytes, resources: page.node.Resources() }
  const c = page.getCropBox()
  const m = page.getMediaBox()
  const view = common({ x0: c.x, y0: c.y, x1: c.x + c.width, y1: c.y + c.height }, { x0: m.x, y0: m.y, x1: m.x + m.width, y1: m.y + m.height })
  const far: Box = { x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 }
  walker.run(sheet, ONE, far)
  // Notes are painted over everything else.
  listOf(get(page.node, 'Annots')).forEach((o, i) => {
    const note = dictOf(o)
    const look = note && lookOf(note)
    if (!note || !look || isHiddenNote(note) || nameOf(get(note, 'Subtype')) === 'Popup') return
    const rect = rectOf(note)
    walker.form(look, noteMatrix(look, rect), rect, undefined, 0, undefined, undefined, i)
  })
  return { items: walker.items, glyphs: walker.items.filter((x) => x.kind === 'glyph'), view, turn: ((page.getRotation().angle % 360) + 360) % 360, sheet, strange: walker.strange }
}
