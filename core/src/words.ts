// Letters that belong together.

import type { Box, Glyph } from './walk.ts'
import { common, sizeOf } from './walk.ts'

export interface Word {
  text: string
  glyphs: Glyph[]
  box: Box
}

/** The height of one unit of the font on the page, as a step across the line of writing. */
export function upOf(g: Glyph): { x: number; y: number } {
  const { matrix: m, ctm: c, size } = g.show
  const [a, b] = [size * m[2], size * m[3]]
  return { x: a * c[0] + b * c[2], y: a * c[1] + b * c[3] }
}
export const emOf = (g: Glyph): number => Math.hypot(upOf(g).x, upOf(g).y)

/** How far g begins behind the end of the last letter, along the line and across it, in units of the font size. */
export function stepBetween(last: Glyph, g: Glyph): { along: number; across: number } {
  const em = Math.max(emOf(last), 0.01)
  const up = upOf(last)
  const [ux, uy] = [up.x / em, up.y / em]
  const [dx, dy] = [g.x - last.ex, g.y - last.ey]
  return { along: (dx * uy - dy * ux) / em, across: (dx * ux + dy * uy) / em }
}

export const joined = (boxes: readonly Box[]): Box => ({ x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)) })

/** Words in the order in which the page writes them. */
export function wordsOf(glyphs: readonly Glyph[]): Word[] {
  const out: Word[] = []
  let now: Glyph[] = []
  const end = () => {
    if (now.length) out.push({ text: now.map((g) => g.text).join(''), glyphs: now, box: joined(now.map((g) => g.box)) })
    now = []
  }
  for (const g of glyphs) {
    if (g.text === ' ' || (!g.text && !g.width)) {
      end()
      continue
    }
    const last = now.at(-1)
    if (last) {
      const { along, across } = stepBetween(last, g)
      if (Math.abs(across) > 0.35 || along > 0.2 || along < -0.5) end()
    }
    now.push(g)
  }
  end()
  return out
}

/** Puts words into a readable line of text, with a break where the page has one. */
export function sayWords(words: readonly Word[]): string {
  let s = ''
  words.forEach((w, i) => {
    const last = words[i - 1]?.glyphs.at(-1)
    const far = last && Math.abs(stepBetween(last, w.glyphs[0]!).across) > 0.5
    s += (i ? (far ? '\n' : ' ') : '') + w.text
  })
  return s
}

/** The part of a box that lies inside another, from 0 to 1. */
export const within = (a: Box, b: Box): number => sizeOf(common(a, b)) / Math.max(1e-9, sizeOf(a))

/** A word without the marks round it: a name is the same name with a comma behind it. */
export const bare = (word: string): string => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

/** Shorter words turn up by chance in dates and numbers, and say nothing there. */
export const longEnough = (word: string): boolean => word.length >= 4
