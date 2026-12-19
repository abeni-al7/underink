import { bare, longEnough } from '@underink/core/words'
import type { Place, PlaceKind, Why } from '@underink/core'
import type { Checked, PageInfo } from './protocol.ts'

export const WHY: Record<Why, string> = {
  covered: 'under a bar',
  note: 'under a bar that is only a note',
  'same colour': 'in the colour of the paper behind it',
  'scan layer': 'behind a scan',
  'not shown': 'held back, on a hidden layer or cut off',
  outside: 'past the edge of the page',
}

export const PLACE: Record<PlaceKind, { name: string; fate: string }> = {
  revision: { name: 'Older version', fate: 'Not in the copy' },
  note: { name: 'Note', fate: 'Goes if it is under a mark or repeats a cut word' },
  field: { name: 'Form field', fate: 'Goes if it is under a mark or repeats a cut word' },
  title: { name: 'About the file', fate: 'Not in the copy' },
  bookmark: { name: 'Bookmark', fate: 'Goes if it repeats a cut word' },
  attachment: { name: 'Attached file', fate: 'Not in the copy' },
  script: { name: 'Program', fate: 'Not in the copy' },
  alternative: { name: 'Text for reading aloud', fate: 'Goes if it repeats a cut word' },
  signature: { name: 'Signature', fate: 'No longer valid in a changed file' },
  layer: { name: 'Hidden layer', fate: 'Stays, unless its words are marked' },
  thumbnail: { name: 'Small picture of the page', fate: 'Not in the copy' },
}

export const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : more}`
export const pagesOf = (p: readonly number[]) => (p.length === 1 ? `page ${p[0]! + 1}` : `pages ${p.map((x) => x + 1).join(', ')}`)

export interface Rest {
  word: string
  pages: number[]
}
export interface Line {
  /** In order, worth a look, or a fault that keeps the copy back. */
  state: 'ok' | 'look' | 'fault'
  text: string
  more?: string
  list?: Rest[]
}
/** What the second reader and the search through the new file found. */
export interface Seen {
  /** Words that the second reader still finds under the bars, with their page. */
  under: { page: number; text: string }[]
  /** Words that are still there and cannot be seen. */
  hidden: { page: number; text: string }[]
}

export const passed = (c: Checked, s: Seen) => !s.under.length && !c.traces.length && !c.saves

const gather = (list: readonly { word: string; pages: readonly number[] }[]): Rest[] => {
  const all = new Map<string, Set<number>>()
  for (const { word, pages } of list) all.set(word, new Set([...(all.get(word) ?? []), ...pages]))
  return [...all].map(([word, on]) => ({ word, pages: [...on].sort((a, b) => a - b) }))
}
/** What is still in the copy and cannot be seen there. Nobody who only looks at it would know. */
export const unseen = (s: Seen): Rest[] => gather(s.hidden.map((h) => ({ word: bare(h.text) || 'Letters without names', pages: [h.page] })))
/** Cut names and numbers that anyone can read elsewhere. Everyday words that were in a cut line say nothing. */
export const readable = (c: Checked, s: Seen): Rest[] => {
  const hidden = new Set(unseen(s).flatMap((h) => h.pages.map((p) => `${h.word}|${p}`)))
  return gather(c.still.filter((w) => /[\p{Lu}\p{N}]/u.test(w.word)).map((w) => ({ word: w.word, pages: w.pages.filter((p) => !hidden.has(`${w.word}|${p}`)) }))).filter((w) => w.pages.length)
}
/** Pages that hold no text at all. Names on them cannot be found, and nothing on them can be checked. */
export const silent = (pages: readonly PageInfo[]): number[] => pages.flatMap((p, i) => (p.words.length ? [] : [i]))
export const silence = (on: readonly number[]) =>
  `${on.length === 1 ? 'Page' : 'Pages'} ${on.map((p) => p + 1).join(', ')} ${on.length === 1 ? 'holds' : 'hold'} no text, only pictures or drawings. Names there cannot be found or checked. Read ${on.length === 1 ? 'it' : 'them'} yourself and mark with Box.`

export function report(c: Checked, s: Seen, before: { places: readonly Place[]; pages: readonly PageInfo[]; locked: boolean }): Line[] {
  const bars = c.pages.reduce((n, p) => n + p.bars.length, 0)
  const searched = c.words.filter(longEnough)
  const short = c.words.filter((w) => !longEnough(w))
  const out: Line[] = []
  const hidden = unseen(s)
  if (hidden.length) out.push({ state: 'look', text: 'You cannot see these in the copy, but anyone can copy them out of it:', list: hidden })
  const open = readable(c, s)
  if (open.length) out.push({ state: 'look', text: 'These can be read in the copy, at places you did not mark:', list: open })
  if (s.under.length) out.push({ state: 'fault', text: `Under the bars a second reader still finds: ${s.under.map((u) => `\u201c${u.text}\u201d on page ${u.page + 1}`).join(', ')}.` })
  else if (bars) out.push({ state: 'ok', text: `A second reader opened the copy and found no text under the ${many(bars, 'bar')}.`, more: 'A mark that runs over several lines has a bar on each.' })
  if (c.traces.length) out.push({ state: 'fault', text: `Cut words still turn up outside of the pages: ${c.traces.join(', ')}.` })
  else if (searched.length)
    out.push({
      state: 'ok',
      text: `${many(searched.length, 'cut word')} ${searched.length === 1 ? 'was' : 'were'} looked for outside of the pages: in titles, bookmarks, notes, fields, names and the other texts of the file. None was found.`,
      ...(short.length && { more: `Too short to be looked for there: ${short.join(', ')}` }),
    })
  out.push(c.saves ? { state: 'fault', text: `The copy still holds ${many(c.saves, 'older version')}.` } : { state: 'ok', text: `No older version is inside of the copy.${before.places.some((p) => p.kind === 'revision') ? ' The original had one.' : ''}` })
  for (const p of c.places) {
    const { name } = PLACE[p.kind]
    out.push({ state: 'look', text: `Still in the copy: ${name.toLowerCase()}${p.page !== undefined ? ` on page ${p.page + 1}` : ''}${p.text || p.kind !== 'layer' ? '' : ` \u201c${p.name}\u201d`}`, ...(p.text && { more: p.text }) })
  }
  const quiet = silent(before.pages)
  if (quiet.length) out.push({ state: 'look', text: silence(quiet) })
  for (const p of c.pages) if (p.pictured.length) out.push({ state: 'look', text: `Page ${p.page + 1} is now a picture, so its text cannot be searched or copied.`, more: `Reason: ${p.pictured.join('; ')}.` })
  const kept = c.pages.reduce((n, p) => n + p.kept, 0)
  if (kept) out.push({ state: 'look', text: `${many(kept, 'line')} had no room to be set again. The gap there is still as wide as the words were.` })
  if (c.letters.length) out.push({ state: 'look', text: `A font in the file still holds the shape of letters that only the cut words had: ${c.letters.join(' ')}` })
  if (c.notes) out.push({ state: 'ok', text: `${many(c.notes, 'note, link or field', 'notes, links and fields')} went with the cuts.` })
  if (before.locked) out.push({ state: 'look', text: 'The original was locked with a password or had limits on what may be done with it. The copy has neither.' })
  return out
}
