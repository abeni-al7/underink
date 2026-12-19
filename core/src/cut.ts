// Takes marked places out of the drawing commands of a page.
//
// A letter that is cut is not only left out. What stands after it on the line would still say, to a thousandth of a letter, how wide the
// missing part was, and that is often enough to tell one name from another. So the whole line is set again: every bar has the same width,
// every space has the same width, and the letters follow each other by the widths of the font and nothing else.

import { PDFDict, PDFRawStream, PDFRef, type PDFContext, type PDFDocument, type PDFPage, type PDFStream } from '@cantoo/pdf-lib'
import { getDict, N } from './pdf.ts'
import { pack } from './pixels.ts'
import { isName, readOps, write, type Op } from './tokens.ts'
import { common, invert, mul, put, sizeOf, type Box, type Fill, type Glyph, type Item, type Matrix, type Page, type Picture, type Sheet, type Show } from './walk.ts'
import { emOf, joined, stepBetween, upOf, within } from './words.ts'

export interface CutOptions {
  /** Set the line again so that the gap says nothing. Otherwise everything stays where it was. */
  close: boolean
}

export interface CutResult {
  /** The bars to draw, in units of the page. */
  bars: Box[]
  /** Words that were taken out, as the file had them. */
  gone: string[]
  /** Why the commands could not be cut cleanly. The page must become a picture. */
  giveUp: string[]
  /** Lines that could not be set again because there was no room. Their gap still has its old width. */
  kept: number
  /** The number of letters, pictures and drawn shapes that were taken out or changed. */
  letters: number
  pictures: number
  shapes: number
}

/** Changes the pixels of a picture. Gives null when its kind is not understood. */
export type Blacken = (stream: PDFStream, parts: readonly Box[]) => Promise<PDFRawStream | null>

/** Width of every bar, and of every space on a line that has one, in font sizes. */
const BAR = 2.4
const SPACE = 0.27
/** A gap parts two columns when it is wider than the first of these, or than the second and the usual gap of its line twice over. */
const COLUMN = [1.4, 0.75] as const

type Edit = { drop: true } | { text: string }
interface Work {
  edits: Map<number, Edit>
  /** Other streams to draw in place of the ones that were there, by their place in the commands. */
  swap: Map<number, PDFRawStream>
}

const hit = (g: Glyph, regions: readonly Box[]): boolean => {
  const em = emOf(g)
  // The box of a letter is taller than its ink. A region that only brushes the line above or below does not mean it.
  const flat = Math.abs(g.ey - g.y) < 0.05 * em
  const b = flat ? { ...g.box, y0: Math.min(g.y, g.y + 0.45 * upOf(g).y), y1: Math.max(g.y, g.y + 0.45 * upOf(g).y) } : g.box
  const w = Math.max(b.x1 - b.x0, 0.01)
  const h = Math.max(b.y1 - b.y0, 0.01)
  return regions.some((r) => {
    const c = common(b, r)
    return c.x1 - c.x0 > 0.2 * w && c.y1 - c.y0 > 0.3 * h
  })
}

interface Placed {
  g: Glyph
  /** Along the line from the first letter, and across it, on the page. */
  along: number
  across: number
}

/** The stretch of a line round a cut: everything that has to move with it, in the order of reading. */
function stretches(glyphs: readonly Glyph[], cut: ReadonlySet<Glyph>): Placed[][] {
  const out: Placed[][] = []
  const done = new Set<Glyph>()
  for (const seed of cut) {
    if (done.has(seed)) continue
    const em = emOf(seed)
    const up = upOf(seed)
    const u = { x: up.x / em, y: up.y / em }
    const place = (g: Glyph): Placed => ({ g, along: (g.x - seed.x) * u.y - (g.y - seed.y) * u.x, across: (g.x - seed.x) * u.x + (g.y - seed.y) * u.y })
    const length = (g: Glyph) => Math.hypot(g.ex - g.x, g.ey - g.y)
    const line = glyphs
      .filter((g) => {
        if (done.has(g) || g.show.sheet !== seed.show.sheet) return false
        const v = upOf(g)
        const e = emOf(g)
        if (v.x * u.x + v.y * u.y < 0.99 * e) return false
        // Small raised letters belong to the line as well.
        const a = place(g).across
        return Math.abs(a) < 0.12 * em || (e < 0.8 * em && Math.abs(a) < 0.55 * em)
      })
      .map(place)
      .sort((a, b) => a.along - b.along)
    const at = line.findIndex((p) => p.g === seed)
    let [from, to] = [at, at]
    const letters = line.filter((p) => !isSpace(p.g))
    const gaps = letters.slice(1).map((p, i) => p.along - letters[i]!.along - length(letters[i]!.g)).filter((x) => x > 0.12 * em)
    const limit = Math.min(COLUMN[0], Math.max(COLUMN[1], (2.2 * Math.min(...gaps)) / em)) * em
    const near = (a: Placed, b: Placed) => b.along - a.along - length(a.g) < (framed(a.g, b.g) ? 0.4 * em : limit) || (cut.has(a.g) && cut.has(b.g) && b.along - a.along - length(a.g) < 2 * COLUMN[0] * em)
    while (from > 0 && near(line[from - 1]!, line[from]!)) from--
    while (to < line.length - 1 && near(line[to]!, line[to + 1]!)) to++
    const part = line.slice(from, to + 1)
    const start = part[0]!.along
    for (const p of part) {
      p.along -= start
      done.add(p.g)
    }
    out.push(part)
  }
  return out
}

/** Two words that are drawn inside of different frames, as the cells of a table are. */
const framed = (a: Glyph, b: Glyph) => Math.abs(a.show.clip.x0 - b.show.clip.x0) > 1 || Math.abs(a.show.clip.x1 - b.show.clip.x1) > 1

const isSpace = (g: Glyph) => g.text === ' ' || (!g.text && g.size === 1 && g.code === 32)

interface Line {
  parts: Placed[]
  bars: Box[]
  kept: boolean
}

/** Gives every letter that stays its new place. */
function setLine(parts: Placed[], cut: ReadonlySet<Glyph>, close: boolean, room: number): Line {
  const first = parts[0]!
  const em = Math.max(...parts.map((p) => emOf(p.g)))
  const up = upOf(first.g)
  const e = emOf(first.g)
  const u = { x: up.x / e, y: up.y / e }
  const bar = (from: number, to: number): Box => {
    const p = (a: number, c: number) => ({ x: first.g.x + a * u.y + c * u.x, y: first.g.y - a * u.x + c * u.y })
    const q = [p(from, -0.22 * em), p(to, -0.22 * em), p(from, 0.8 * em), p(to, 0.8 * em)]
    return { x0: Math.min(...q.map((x) => x.x)), y0: Math.min(...q.map((x) => x.y)), x1: Math.max(...q.map((x) => x.x)), y1: Math.max(...q.map((x) => x.y)) }
  }
  const length = (p: Placed) => Math.hypot(p.g.ex - p.g.x, p.g.ey - p.g.y)
  const inPlace = (): Line => {
    const bars: Box[] = []
    let run: Placed[] = []
    const end = () => {
      if (run.length) bars.push(bar(run[0]!.along, run.at(-1)!.along + length(run.at(-1)!)))
      run = []
    }
    for (const p of parts) cut.has(p.g) ? run.push(p) : end()
    end()
    return { parts: parts.filter((p) => !cut.has(p.g)), bars, kept: true }
  }
  if (!close) return inPlace()

  const set = (width: number) => {
    const out: Placed[] = []
    const bars: Box[] = []
    let x = 0
    let last: Placed | null = null
    let inBar = false
    for (const p of parts) {
      if (cut.has(p.g)) {
        if (!inBar) {
          // A bar stands off from the word before it as a word would.
          const gap = last && !isSpace(last.g) && (isSpace(p.g) || p.along - last.along - length(last) > 0.15 * em) ? SPACE * em : 0
          bars.push(bar(x + gap, x + gap + width * em))
          x += gap + width * em
        }
        inBar = true
        last = p
        continue
      }
      const gap = last ? p.along - last.along - length(last) : 0
      if (isSpace(p.g)) {
        out.push({ ...p, along: x })
        x += SPACE * em
      } else {
        if (last && (inBar && isSpace(last.g) ? true : !isSpace(last.g) && gap > 0.15 * em)) x += SPACE * em
        out.push({ ...p, along: x })
        // Letters set wide apart stay so, in coarse steps, so that the exact distance does not speak of the old line.
        const wide = (p.g.show.letter * p.g.show.wide) / (p.g.show.size || 1)
        x += length(p) + Math.round(wide * 20) / 20 * emOf(p.g)
      }
      inBar = false
      last = p
    }
    return { out, bars, x }
  }
  for (const width of [BAR, 1.6, 1]) {
    const { out, bars, x } = set(width)
    if (x <= room) return { parts: out, bars, kept: false }
  }
  return inPlace()
}

const n = (v: number) => String(Math.round(v * 1000) / 1000)
const matrixText = (m: Matrix) => `${[m[0], m[1], m[2], m[3]].map((v) => String(Math.round(v * 1e5) / 1e5)).join(' ')} ${n(m[4])} ${n(m[5])}`

const stateOf = (s: Show) => `${write({ name: s.fontName })} ${n(s.size)} Tf ${n(s.wide * 100)} Tz ${s.mode} Tr 0 Tc 0 Tw 0 Ts`
const codeBytes = (g: Glyph) => Uint8Array.from({ length: g.size }, (_, i) => Math.floor(g.code / 256 ** (g.size - 1 - i)) % 256)

/** Commands that write letters at given places, seen from the matrix of one show command. */
function writeLine(line: Line, first: Glyph, base: Show): string | null {
  const back = invert(base.ctm)
  if (!back) return null
  const em = emOf(first)
  const up = upOf(first)
  const u = { x: up.x / em, y: up.y / em }
  let s = ''
  let state = ''
  let i = 0
  while (i < line.parts.length) {
    // As many letters as can stand in one string: same settings, and each where the one before it ends.
    const a = line.parts[i]!
    const how = a.g.show
    const bytes: number[] = [...codeBytes(a.g)]
    let end = a.along + Math.hypot(a.g.ex - a.g.x, a.g.ey - a.g.y)
    let k = i + 1
    const same = (b: Show) => b.fontName === how.fontName && b.size === how.size && b.wide === how.wide && b.mode === how.mode && b.rise === how.rise && b.paint === how.paint && Math.abs(emOf(line.parts[k]!.g) - emOf(a.g)) < 1e-3
    while (k < line.parts.length && same(line.parts[k]!.g.show) && Math.abs(line.parts[k]!.along - end) < 0.002 * em && Math.abs(line.parts[k]!.across - a.across) < 0.01 * em) {
      const b = line.parts[k]!
      bytes.push(...codeBytes(b.g))
      end = b.along + Math.hypot(b.g.ex - b.g.x, b.g.ey - b.g.y)
      k++
    }
    const at = { x: first.x + a.along * u.y + (a.across - line.parts[0]!.across) * u.x, y: first.y - a.along * u.x + (a.across - line.parts[0]!.across) * u.y }
    const m = mul(how.matrix, how.ctm)
    const t = mul([m[0], m[1], m[2], m[3], at.x, at.y], back)
    const settings = `${how.paint} ${stateOf(how)}`
    if (settings !== state) s += `${settings} `
    state = settings
    s += `${matrixText(t)} Tm ${write(Uint8Array.from(bytes))} Tj\n`
    i = k
  }
  return s
}

const PAINTS = new Set(['f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'S', 's', 'sh', 'Do', 'BI', 'Tj', 'TJ', "'", '"'])
/** Keys under which a second reading of a part is kept. */
export const SAID = ['ActualText', 'Alt', 'E', 'T']
const PLACES = new Set(['Td', 'TD', 'Tm', 'T*', 'TL'])

/** Writes a sheet again with its changes. Positions that only served what is gone are dropped too, since they tell where it ended. */
function rewrite(sheet: Sheet, work: Work, glyphs: readonly Glyph[], names: ReadonlyMap<number, string>): Uint8Array {
  const { ops, bytes } = sheet
  const out: (string | [number, number] | null)[] = ops.map((o) => [o.from, o.to])
  const gone = new Set<number>()
  for (const [i, e] of work.edits) {
    out[i] = 'drop' in e ? null : e.text
    if ('drop' in e) gone.add(i)
  }
  for (const [i, name] of names) out[i] = `${write({ name })} Do`

  // A second reading of the text, given for programs that read aloud, holds the old words as well.
  ops.forEach((o, i) => {
    const d = o.args[1]
    if (o.op !== 'BDC' || !(d instanceof Map) || !SAID.some((k) => d.has(k))) return
    out[i] = `${write(o.args[0]!)} ${write(new Map([...d].filter(([k]) => !SAID.includes(k))))} BDC`
  })

  // Text blocks with a change: every string gets its own full position, and the steps between strings go.
  const shows = new Map<number, Glyph>()
  for (const g of glyphs) if (g.show.sheet === sheet && !shows.has(g.show.op)) shows.set(g.show.op, g)
  for (let i = 0; i < ops.length; i++) {
    if (ops[i]!.op !== 'BT') continue
    let end = i
    while (end < ops.length && ops[end]!.op !== 'ET') end++
    if (![...work.edits.keys()].some((k) => k > i && k < end && /^(Tj|TJ|'|")$/.test(ops[k]!.op))) continue
    for (let k = i + 1; k < end; k++) {
      const { op, args } = ops[k]!
      if (PLACES.has(op)) out[k] = null
      const how = shows.get(k)?.show
      if (!/^(Tj|TJ|'|")$/.test(op) || work.edits.has(k)) continue
      if (!how) {
        out[k] = null
        continue
      }
      const spacing = op === '"' ? `${n(how.word)} Tw ${n(how.letter)} Tc ` : ''
      out[k] = `${spacing}${matrixText(how.matrix)} Tm ${op === 'TJ' ? `${write(args)} TJ`.replace(/^\[(.*)\] TJ$/s, '$1 TJ') : `${write(args.at(-1) ?? new Uint8Array())} Tj`}`
    }
  }

  // Saved states in which nothing is painted any more.
  const open: { at: number; paints: boolean; marks: number }[] = []
  ops.forEach((o, i) => {
    const top = open.at(-1)
    if (o.op === 'q') open.push({ at: i, paints: false, marks: 0 })
    else if (o.op === 'Q' && top) {
      open.pop()
      const touched = [...gone].some((k) => k > top.at && k < i)
      if (!top.paints && !top.marks && touched) for (let k = top.at; k <= i; k++) out[k] = null
      else if (open.length) {
        open.at(-1)!.paints ||= top.paints
        open.at(-1)!.marks += top.marks
      }
    } else if (top) {
      if (PAINTS.has(o.op) && out[i]) top.paints = true
      if (o.op === 'BDC' || o.op === 'BMC') top.marks++
      if (o.op === 'EMC') top.marks--
    }
  })
  const encoder = new TextEncoder()
  const parts = out.filter((x) => x !== null).map((x) => (typeof x === 'string' ? encoder.encode(x) : bytes.subarray(x[0], x[1])))
  return lines(parts)
}

/**
 * Takes out what is left over from the cut: text blocks without text, font settings that nothing uses, and font names with numbers that skip.
 * All of it would say how many words there were.
 */
function tidy(bytes: Uint8Array, resources: PDFDict, context: PDFContext): Uint8Array {
  const ops = readOps(bytes)
  const skip = new Set<number>()
  const shows = (o: Op) => /^(Tj|TJ|'|")$/.test(o.op)
  ops.forEach((o, i) => {
    if (o.op === 'BT') {
      let k = i + 1
      while (k < ops.length && ops[k]!.op !== 'ET' && !shows(ops[k]!) && !['BDC', 'BMC', 'EMC', 'Tr'].includes(ops[k]!.op)) k++
      if (ops[k]?.op === 'ET') skip.add(i).add(k)
    }
    if (o.op !== 'Tf') return
    for (let k = i + 1; k < ops.length && !shows(ops[k]!) && !['q', 'Q', 'Do'].includes(ops[k]!.op); k++)
      if (ops[k]!.op === 'Tf') {
        skip.add(i)
        break
      }
  })
  const old = getDict(resources, 'Font')
  const fonts = context.obj({}) as PDFDict
  const names = new Map<string, string>()
  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []
  ops.forEach((o, i) => {
    if (skip.has(i)) return
    const font = o.op === 'Tf' && isName(o.args[0]) ? o.args[0].name : null
    const value = font === null ? undefined : old?.get(N(font))
    if (font === null || !value) {
      parts.push(bytes.subarray(o.from, o.to))
      return
    }
    const same = value.toString()
    if (!names.has(same)) {
      names.set(same, `F${names.size + 1}`)
      fonts.set(N(names.get(same)!), value)
    }
    parts.push(encoder.encode(`${write({ name: names.get(same)! })} ${write(o.args[1] ?? 0)} Tf`))
  })
  if (old) resources.set(N('Font'), fonts)
  return lines(parts)
}

export function lines(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length + 1, 0)).fill(10)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length + 1
  }
  return out
}

/** The part of a picture that lies under a region, from its top left, each side from 0 to 1. */
export function partOf(p: Picture, r: Box): Box | null {
  const back = invert(p.matrix)
  if (!back) return null
  const c = common(p.box, r)
  if (!sizeOf(c)) return null
  const q = [put(back, c.x0, c.y0), put(back, c.x1, c.y0), put(back, c.x0, c.y1), put(back, c.x1, c.y1)]
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  return { x0: clamp(Math.min(...q.map((a) => a.x))), x1: clamp(Math.max(...q.map((a) => a.x))), y0: clamp(1 - Math.max(...q.map((a) => a.y))), y1: clamp(1 - Math.min(...q.map((a) => a.y))) }
}

const copyDict = (context: PDFContext, d: PDFDict | undefined): PDFDict => {
  const out = context.obj({}) as PDFDict
  for (const [k, v] of d?.entries() ?? []) out.set(k, v)
  return out
}

/** Cuts the regions out of one page and writes it back into the document. */
export async function cutPage(doc: PDFDocument, at: PDFPage, page: Page, regions: readonly Box[], options: CutOptions, blacken: Blacken): Promise<CutResult> {
  const result: CutResult = { bars: [], gone: [], giveUp: [...page.strange], kept: 0, letters: 0, pictures: 0, shapes: 0 }
  if (!regions.length || result.giveUp.length) return result
  const works = new Map<Sheet, Work>()
  const workOf = (s: Sheet): Work => {
    let w = works.get(s)
    if (!w) works.set(s, (w = { edits: new Map(), swap: new Map() }))
    return w
  }

  // Letters. Notes are not set again: the ones that are touched are taken away whole.
  const cut = new Set(page.glyphs.filter((g) => g.show.sheet.note === undefined && hit(g, regions)))
  result.letters = cut.size
  const ordered = page.glyphs.filter((g) => cut.has(g))
  let word: Glyph[] = []
  const endWord = () => {
    const text = word.map((g) => g.text).join('').trim()
    if (text) result.gone.push(text)
    word = []
  }
  for (const g of ordered) {
    const last = word.at(-1)
    if (last && (isSpace(g) || Math.abs(stepBetween(last, g).along) > 0.2 || Math.abs(stepBetween(last, g).across) > 0.35)) endWord()
    if (!isSpace(g)) word.push(g)
  }
  endWord()

  // What else is in each region. A bar over a picture or a drawing has to keep its size, and no line may close up into it.
  const near = regions.map((r) => ({ x0: r.x0 - 2, y0: r.y0 - 2, x1: r.x1 + 2, y1: r.y1 + 2 }))
  const isBar = (it: Item): it is Fill => it.kind === 'fill' && it.straight && it.colour !== null && Math.max(...it.colour) < 0.6
  const oldBars = page.items.filter(isBar)
  const full = regions.map((r, i) => {
    if (!page.glyphs.some((g) => cut.has(g) && sizeOf(common(g.box, r)) > 0)) return true
    return page.items.some((it) => {
      if (it.kind === 'glyph' || it.sheet.note !== undefined) return false
      if (it.kind === 'picture') return sizeOf(common(it.box, r)) > 0.5
      const inside = within(it.box, near[i]!) > 0.9 && !(it.kind === 'fill' && it.straight) && it.box.y1 - it.box.y0 > 3
      // The pattern on an old bar is part of it.
      return inside && !oldBars.some((b) => within(it.box, b.box) > 0.9 && within(b.box, near[i]!) > 0.9)
    })
  })
  const fixed = [...regions.filter((_, i) => full[i]), ...oldBars.map((b) => b.box).filter((b) => !near.some((r) => within(b, r) > 0.97))]

  const lines = stretches(page.glyphs.filter((g) => g.show.sheet.note === undefined), cut)
  const moved: Box[] = []
  /** Letters of a string that stand in no line with a cut, and have been written again already. */
  const again = new Set<Glyph>()
  for (const parts of lines) {
    const first = parts[0]!.g
    const em = emOf(first)
    const level = Math.abs(first.ey - first.y) < 0.02 * em && first.ex > first.x
    const mine = new Set(parts.map((p) => p.g))
    const old = parts.at(-1)!.along + Math.hypot(parts.at(-1)!.g.ex - parts.at(-1)!.g.x, parts.at(-1)!.g.ey - parts.at(-1)!.g.y)
    // How far the line may reach: to the next thing on the same height, or near the edge of the page.
    const next = level ? Math.min(page.view.x1 - 12, first.show.clip.x1 - 2, ...page.glyphs.filter((g) => !mine.has(g) && Math.abs(g.y - first.y) < 0.6 * em && g.x > first.x + old - 0.1 * em && !isSpace(g)).map((g) => g.x - 0.3 * em)) - first.x : old
    const under = parts.some((p) => cut.has(p.g) && fixed.some((r) => within(p.g.box, r) > 0.3))
    const line = setLine(parts, cut, options.close && !under, Math.max(old, next))
    if (options.close && line.kept && !under) result.kept++
    result.bars.push(...line.bars)
    if (!line.kept) moved.push(joined(parts.slice(parts.findIndex((p) => cut.has(p.g))).map((p) => p.g.box)))
    const sheet = first.show.sheet
    const { edits } = workOf(sheet)
    const ops = [...new Set(parts.map((p) => p.g.show.op))].sort((a, b) => a - b)
    const text = writeLine(line, first, first.show)
    if (text === null) result.giveUp.push('a line is drawn in a way that cannot be set again')
    // One string may hold more than this line, for example two columns. What is not part of it is written where it was.
    const rest = page.glyphs.filter((g) => g.show.sheet === sheet && !mine.has(g) && !cut.has(g) && ops.includes(g.show.op))
    for (const op of ops) if (!edits.has(op)) edits.set(op, { drop: true })
    const home = first.show.op
    const before = edits.get(home)
    const others = rest.filter((g) => !again.has(g) && !lines.some((l) => l !== parts && l.some((p) => p.g === g)))
    for (const g of others) again.add(g)
    const extra = others.map((g) => writeLine({ parts: [{ g, along: 0, across: 0 }], bars: [], kept: true }, g, first.show) ?? '').join('')
    const s = first.show
    const restore = `${s.paint} ${stateOf(s)} ${n(s.letter)} Tc ${n(s.word)} Tw ${n(s.rise)} Ts`
    edits.set(home, { text: `${before && 'text' in before ? `${before.text}\n` : ''}${text ?? ''}${extra}${restore}` })
  }

  // Shapes: the bar that was there, its pattern, lines and outlines of letters inside of the region.
  const paths = new Map<Sheet, Map<number, { from: number; to: number }[]>>()
  const all = new Map<Sheet, Map<number, number>>()
  for (const it of page.items) {
    if (it.kind !== 'fill' && it.kind !== 'line') continue
    if (it.sheet.note !== undefined) continue
    const { path, box, sheet } = it
    const counts = all.get(sheet) ?? new Map<number, number>()
    all.set(sheet, counts.set(path.paint, (counts.get(path.paint) ?? 0) + 1))
    // Underlines of words that have moved would show where they ended.
    const thin = box.y1 - box.y0 < 2.5 && moved.some((m) => box.x1 > m.x0 && box.x0 >= m.x0 - 3 && box.x1 <= m.x1 + 3 && box.y0 > m.y0 - 1 && box.y1 < m.y1)
    if (!thin && !near.some((r) => within(box, r) > 0.97)) {
      const over = near.findIndex((r) => within(box, r) > 0.12 && within(r, box) > 0.02)
      if (over >= 0 && !it.simple) result.giveUp.push('a drawing runs out from under a bar')
      continue
    }
    const mine = paths.get(sheet) ?? new Map<number, { from: number; to: number }[]>()
    paths.set(sheet, mine.set(path.paint, [...(mine.get(path.paint) ?? []), path]))
    result.shapes++
  }
  for (const [sheet, byPaint] of paths)
    for (const [paint, pieces] of byPaint) {
      const { edits } = workOf(sheet)
      if (paint === pieces[0]!.from) {
        edits.set(paint, { drop: true })
        continue
      }
      const whole = pieces.length >= (all.get(sheet)?.get(paint) ?? 0)
      const clips = page.items.some((x) => (x.kind === 'fill' || x.kind === 'line') && x.sheet === sheet && x.path.paint === paint && x.path.clips)
      if (clips) {
        if (whole) edits.set(paint, { text: 'n' })
        else result.giveUp.push('a shape under a bar also frames other parts')
        continue
      }
      for (const p of pieces) for (let k = p.from; k <= p.to; k++) edits.set(k, { drop: true })
      if (whole) edits.set(paint, { drop: true })
    }

  // Pictures.
  const changed = new Map<PDFStream, PDFRawStream | null>()
  for (const it of page.items) {
    if (it.kind !== 'picture' || it.sheet.note !== undefined) continue
    const on = regions.filter((r) => sizeOf(common(it.box, r)) > 0.5)
    if (!on.length) continue
    result.pictures++
    const { edits, swap } = workOf(it.sheet)
    if (near.some((r) => within(it.box, r) > 0.97)) {
      edits.set(it.op, { drop: true })
      continue
    }
    const parts = on.map((r) => partOf(it, r)).filter((p) => p !== null)
    const black = it.stream ? await blacken(changed.get(it.stream) ?? it.stream, parts) : null
    if (!black) result.giveUp.push('a picture under a bar is packed in a way that cannot be changed here')
    else swap.set(it.op, black)
  }
  result.bars.push(...regions.filter((_, i) => full[i]))
  if (result.giveUp.length) return result

  // Streams inside of streams get a copy of their own, because other pages may draw the same one.
  const touched = new Set(works.keys())
  for (const s of touched) if (s.from) touched.add(s.from.sheet)
  const deep = (s: Sheet): number => (s.from ? 1 + deep(s.from.sheet) : 0)
  const { context } = doc
  let count = 0
  const copies = new Map<Sheet, PDFRawStream>()
  for (const sheet of [...touched].sort((a, b) => deep(b) - deep(a))) {
    const work = workOf(sheet)
    for (const [s, copy] of copies) if (s.from?.sheet === sheet) work.swap.set(s.from.op, copy)
    const resources = copyDict(context, sheet.resources)
    const objects = copyDict(context, getDict(sheet.resources, 'XObject'))
    const names = new Map<number, string>()
    for (const [op, stream] of work.swap) {
      const name = `Cut${count++}`
      names.set(op, name)
      objects.set(N(name), context.register(stream))
    }
    if (names.size) resources.set(N('XObject'), objects)
    const raw = rewrite(sheet, work, page.glyphs, names)
    // A drawing without resources of its own leans on these, names included.
    const leaned = page.items.some((it) => {
      const s = it.kind === 'glyph' ? it.show.sheet : it.sheet
      return s !== sheet && s.resources === sheet.resources
    })
    const bytes = leaned ? raw : tidy(raw, resources, context)
    // Names that are no longer used keep the old stream, and with it the old words, inside of the file.
    const used = new Set<string>()
    sheet.ops.forEach((o, i) => {
      const e = work.edits.get(i)
      if (o.op === 'Do' && isName(o.args[0])) used.add(names.get(i) ?? (e && 'drop' in e ? '' : o.args[0].name))
    })
    for (const key of objects.keys()) if (!used.has(key.decodeText())) objects.delete(key)
    if (objects.keys().length || getDict(sheet.resources, 'XObject')) resources.set(N('XObject'), objects)
    if (sheet.form) {
      const dict = copyDict(context, sheet.form.dict)
      for (const k of ['Filter', 'DecodeParms', 'Length', 'PieceInfo', 'Metadata', 'LastModified']) dict.delete(N(k))
      dict.set(N('Resources'), resources)
      copies.set(sheet, pack(context, bytes, dict))
    } else {
      at.node.set(N('Contents'), context.register(pack(context, bytes, context.obj({}) as PDFDict)))
      at.node.set(N('Resources'), resources)
    }
  }
  return result
}

/** Draws the bars over what is on the page now. A reading program for the blind says "redacted" there. */
export function drawBars(doc: PDFDocument, at: PDFPage, bars: readonly Box[], open: number): void {
  if (!bars.length) return
  const { context } = doc
  const text = `${'Q\n'.repeat(open + 1)}${bars.map((b) => `/Span <</ActualText (redacted)>> BDC q 0 g ${n(b.x0)} ${n(b.y0)} ${n(b.x1 - b.x0)} ${n(b.y1 - b.y0)} re f Q EMC`).join('\n')}\n`
  const before = at.node.get(N('Contents'))
  const list = context.obj([]) as import('@cantoo/pdf-lib').PDFArray
  const add = (s: string) => list.push(context.register(pack(context, new TextEncoder().encode(s), context.obj({}) as PDFDict)))
  add('q\n')
  const old = before instanceof PDFRef ? context.lookup(before) : before
  if (old && 'asArray' in old) for (const x of (old as import('@cantoo/pdf-lib').PDFArray).asArray()) list.push(x)
  else if (before) list.push(before)
  add(text)
  at.node.set(N('Contents'), list)
}

/** States that a page saves and never takes back. */
export const openStates = (sheet: Sheet): number => Math.max(0, sheet.ops.reduce((k, o) => Math.max(0, k + (o.op === 'q' ? 1 : o.op === 'Q' ? -1 : 0)), 0))
