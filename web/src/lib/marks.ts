import type { Box } from '@underink/core'
import type { Found, Match, PageInfo } from './protocol.ts'

/** A place that will be cut. */
export interface Mark {
  id: string
  page: number
  boxes: Box[]
  text: string
  from: 'found' | 'search' | 'hand'
}

export const across = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
export const areaOf = (b: Box) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0)
const join = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) })

export const fromFound = (f: Found): Mark => ({ id: f.id, page: f.page, boxes: [f.region], text: f.text, from: 'found' })

/** Words that a drawn rectangle touches, one box for each line. Without words it is the rectangle itself. */
export function fromDrag(page: number, info: PageInfo, r: Box, id: string): Mark {
  const hit = info.words.filter((w) => {
    const h = Math.min(w.box.y1, r.y1) - Math.max(w.box.y0, r.y0)
    const x = Math.min(w.box.x1, r.x1) - Math.max(w.box.x0, r.x0)
    return x > 0 && h > 0.25 * (w.box.y1 - w.box.y0)
  })
  if (!hit.length) return { id, page, boxes: [r], text: '', from: 'hand' }
  const lines = new Map<number, Box>()
  for (const w of hit) lines.set(w.line, lines.has(w.line) ? join(lines.get(w.line)!, w.box) : w.box)
  return { id, page, boxes: [...lines.values()], text: hit.map((w) => w.text).join(' '), from: 'hand' }
}

export const wordAt = (info: PageInfo, x: number, y: number) => info.words.find((w) => x >= w.box.x0 - 1 && x <= w.box.x1 + 1 && y >= w.box.y0 && y <= w.box.y1)

/** Places of a search that are not marked yet. */
export const fresh = (marks: readonly Mark[], found: readonly Match[]): Match[] =>
  found.filter((m) => !m.boxes.every((b) => marks.some((k) => k.page === m.page && k.boxes.some((x) => across(x, b) > 0.8 * areaOf(b)))))

export function regionsOf(marks: readonly Mark[]): [number, Box[]][] {
  const out = new Map<number, Box[]>()
  for (const m of marks) out.set(m.page, [...(out.get(m.page) ?? []), ...m.boxes])
  return [...out]
}
