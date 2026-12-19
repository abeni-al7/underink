import type { Box, Look, Place, Redacted, Why } from '@underink/core'

/** What the page needs to know about a page of the file. Letters stay in the worker. */
export interface PageInfo {
  view: Box
  words: { text: string; box: Box; line: number }[]
}
export interface Found {
  id: string
  page: number
  why: Why
  text: string
  box: Box
  region: Box
  unread: number
}
export interface Match {
  page: number
  boxes: Box[]
  text: string
}
export interface Still {
  word: string
  pages: number[]
}
export interface Checked extends Omit<Redacted, 'bytes'> {
  bytes: Uint8Array
  /** Cut words that still turn up in some part of the new file that is not its visible text. */
  traces: string[]
  /** Cut words that stand elsewhere as ordinary text, because nobody marked them there. */
  still: Still[]
  /** Older versions inside of the new file. */
  saves: number
  places: Place[]
}

export type Ask =
  | { do: 'open'; bytes: Uint8Array; password?: string }
  | { do: 'look'; page: number; look: Look }
  | { do: 'places' }
  | { do: 'search'; what: string }
  | { do: 'redact'; regions: [number, Box[]][]; phrases: string[]; close: boolean; notes: boolean }
  | { do: 'relook'; page: number; look: Look }
export interface Answers {
  open: { pages: PageInfo[]; locked: boolean } | { password: true }
  look: Found[]
  places: Place[]
  search: Match[]
  redact: Checked
  relook: Found[]
}
export type ToWorker = (Ask & { id: number }) | { photo: number; bytes: Uint8Array | null }
export type FromWorker = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string } | { photo: number; page: number; black: Box[] }
