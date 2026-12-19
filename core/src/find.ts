// What can still be read although it cannot be seen.
//
// The question is put to the picture of the page, not to its commands: the file says that there is a letter here, so there should be ink of two
// shades at that place. Where the picture is flat, the letter is hidden, whatever hides it. The commands then tell why.

import type { Box, Colour, Fill, Glyph, Item, Page, Picture } from './walk.ts'
import { emOf, joined, sayWords, wordsOf, within, type Word } from './words.ts'

/** A picture of the page as a reader shows it, not turned, with the top left of the visible part at 0, 0. */
export interface Look {
  width: number
  height: number
  /** Four bytes for each pixel. */
  data: Uint8ClampedArray | Uint8Array
}

export type Why =
  /** Under a bar, a box or a picture that was painted over it. */
  | 'covered'
  /** Under the look of a note, which any reader can move away. */
  | 'note'
  /** Written in the colour of its ground. */
  | 'same colour'
  /** The text layer behind a scan. The picture is blacked out, the layer is not. */
  | 'scan layer'
  /** Held back: on a layer that is switched off, or cut off by a frame. */
  | 'not shown'
  /** Outside of the part of the page that is shown. */
  | 'outside'

export interface Hidden {
  why: Why
  text: string
  words: Word[]
  box: Box
  /** Letters for which the file does not say what they are. A patient reader can still find out. */
  unread: number
}

const light = (c: Colour) => (c ? 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2] : 1)

export interface Shades {
  dark: number
  bright: number
  /** How much of the place has about this shade, from 0 to 1. */
  share(shade: number): number
}

/** Darkest and lightest part of a place in the picture, from 0 to 255. Null when it is too small or outside. */
export function shadesOf(look: Look, page: Page, box: Box): Shades | null {
  const [sx, sy] = [look.width / (page.view.x1 - page.view.x0), look.height / (page.view.y1 - page.view.y0)]
  const x0 = Math.max(0, Math.ceil((box.x0 - page.view.x0) * sx))
  const x1 = Math.min(look.width, Math.floor((box.x1 - page.view.x0) * sx))
  const y0 = Math.max(0, Math.ceil((page.view.y1 - box.y1) * sy))
  const y1 = Math.min(look.height, Math.floor((page.view.y1 - box.y0) * sy))
  if (x1 <= x0 || y1 <= y0) return null
  const count = new Uint32Array(256)
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * look.width + x) * 4
      const v = 0.299 * look.data[i]! + 0.587 * look.data[i + 1]! + 0.114 * look.data[i + 2]!
      count[Math.round(v)]!++
    }
  const all = (x1 - x0) * (y1 - y0)
  return {
    dark: count.findIndex((n) => n > 0),
    bright: count.findLastIndex((n) => n > 0),
    share: (shade) => count.reduce((n, c, v) => n + (Math.abs(v - shade) <= FLAT ? c : 0), 0) / all,
  }
}

/** The part of a letter where its ink is: from the line of writing to the height of an x, and not quite to its sides. */
function inkOf(g: Glyph): Box {
  const em = emOf(g)
  const upright = Math.abs(g.ey - g.y) < 0.05 * em
  if (!upright) return g.box
  const [a, b] = [Math.min(g.x, g.ex), Math.max(g.x, g.ex)]
  const down = g.box.y1 - g.y < g.y - g.box.y0
  const edge = (b - a) * 0.08
  return { x0: a + edge, x1: b - edge, y0: down ? g.y - 0.5 * em : g.y, y1: down ? g.y : g.y + 0.5 * em }
}

/** Two shades closer than this cannot be told apart on a page. */
const FLAT = 26
export type Cover = Fill | Picture
const opaque = (i: Item): i is Cover => (i.kind === 'fill' && i.alpha > 0.9 && i.straight) || (i.kind === 'picture' && !i.clear)

/** What lies over a letter, if anything does. */
const whose = (cover: Cover): Why => (cover.sheet.note === undefined ? 'covered' : 'note')
export function coverOf(page: Page, g: Glyph): Cover | undefined {
  const ink = inkOf(g)
  for (let i = page.items.length - 1; i >= 0; i--) {
    const it = page.items[i]!
    if (it.z < g.z) return undefined
    if (it.z !== g.z && opaque(it) && within(ink, it.box) > 0.55) return it
  }
  return undefined
}

/** A mark like a comma can stick out from a bar that covers the word before it. */
function seen(page: Page, g: Glyph, look: Look | null): boolean {
  if (/[\p{L}\p{N}]/u.test(g.text)) return false
  const cover = coverOf(page, g)
  return !!look && !!cover && within(g.box, cover.box) < 0.5
}

function whyOf(page: Page, g: Glyph, look: Look | null): Why | null {
  if (!/[\p{L}\p{N}]/u.test(g.text) && g.text) return null
  const { view } = page
  const mid = { x: (g.box.x0 + g.box.x1) / 2, y: (g.box.y0 + g.box.y1) / 2 }
  if (mid.x < view.x0 || mid.x > view.x1 || mid.y < view.y0 || mid.y > view.y1) return 'outside'
  const s = look && shadesOf(look, page, inkOf(g))
  // Too small to judge by its look: it is judged with the rest of its word.
  if (look && !s) return null
  const cover = coverOf(page, g)
  if (s && s.bright - s.dark > FLAT) {
    // Not flat, but perhaps only because the bar has a pattern: it still shows its own colour nearly everywhere.
    const shade = cover?.kind === 'fill' && cover.colour ? light(cover.colour) * 255 : 255
    return cover && shade < 150 && s.share(shade) > 0.62 ? whose(cover) : null
  }
  if (cover) return whose(cover)
  if (!s) return null
  const { mode, colour } = g.show
  // Invisible text over an empty part of the page is only noise from the reading of a scan. Over a black part it is what was blacked out.
  if (mode === 3 || mode === 7) return s.bright < 110 ? 'scan layer' : null
  if (!colour) return null
  if (Math.abs(light(colour) * 255 - s.dark) > 2 * FLAT) return Math.abs(light(colour) * 255 - s.bright) > 3 * FLAT && g.text ? 'not shown' : null
  // A thin letter can fill the place that was looked at. Then its sides tell.
  const ink = inkOf(g)
  const side = 0.15 * emOf(g)
  const wide = ink.x1 - ink.x0 < 0.3 * emOf(g) ? shadesOf(look, page, { ...ink, x0: ink.x0 - side, x1: ink.x1 + side }) : s
  if (wide && wide.bright - wide.dark <= FLAT) return 'same colour'
  return null
}

/** Text that the file holds and the page does not show. Without a look only what lies under something is found. */
export function hiddenIn(page: Page, look: Look | null): Hidden[] {
  const out: Hidden[] = []
  let run: { word: Word; why: Why; index: number }[] = []
  const end = () => {
    if (!run.length) return
    const words = run.map((r) => r.word)
    out.push({ why: run[0]!.why, text: sayWords(words), words, box: joined(words.map((w) => w.box)), unread: words.flatMap((w) => w.glyphs).filter((g) => !g.text).length })
    run = []
  }
  wordsOf(page.glyphs).forEach((w, index) => {
    const why = w.glyphs.map((g) => whyOf(page, g, look))
    // A word may stick out from under a bar. The covered letters are what counts, if there is more than a chance hit.
    const hits = w.glyphs.filter((_, i) => why[i])
    const letters = w.glyphs.filter((g) => !g.text || /[\p{L}\p{N}]/u.test(g.text))
    const first = why.find((x) => x)
    if (!first || !letters.length || hits.length < Math.min(2, letters.length) || hits.length < 0.34 * letters.length) return end()
    // Where a pattern runs over the bar, some letters look like ink. What lies under the same bar is hidden with the rest.
    if (first === 'covered' || first === 'note') hits.splice(0, hits.length, ...w.glyphs.filter((g, i) => why[i] || (coverOf(page, g) && !seen(page, g, look))))
    const part = first !== 'covered' && first !== 'note' && hits.length > 0.6 * letters.length ? w : { text: hits.map((g) => g.text).join(''), glyphs: hits, box: joined(hits.map((g) => g.box)) }
    // One letter that a font fails to draw is no secret. A word of which nothing shows may be one.
    if (first === 'not shown' && (hits.length < letters.length || letters.length < 2)) return end()
    const last = run.at(-1)
    if (last && (last.why !== first || last.index !== index - 1)) end()
    run.push({ word: part, why: first, index })
  })
  end()
  return out
}
