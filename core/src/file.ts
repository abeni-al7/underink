// The parts of a file that are not on any page: older versions, notes, form fields, titles, attachments, and what the fonts remember.

import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFStream, PDFString, PDFHexString, type PDFContext, type PDFObject, type PDFPage } from '@cantoo/pdf-lib'
import { SAID, lines } from './cut.ts'
import { fontOf, readCMap, type Font } from './fonts.ts'
import { cmapOf, emptyGlyphs } from './glyf.ts'
import { bytesOf, contentOf, dictOf, get, getDict, listOf, nameOf, numberOf, textOf, N } from './pdf.ts'
import { pack } from './pixels.ts'
import { common, readPage, rectOf, sizeOf, type Box } from './walk.ts'
import { isBytes, readOps, write, type Dict } from './tokens.ts'
import { longEnough, sayWords, wordsOf } from './words.ts'

export type PlaceKind = 'revision' | 'note' | 'field' | 'title' | 'bookmark' | 'attachment' | 'script' | 'alternative' | 'signature' | 'layer' | 'thumbnail'
export interface Place {
  kind: PlaceKind
  /** Page, counted from 0, when there is one. */
  page?: number
  /** What it is called, in the file's own words, and what it says. */
  name: string
  text: string
}

const find = (b: Uint8Array, word: string, from = 0): number => {
  const w = Uint8Array.from(word, (c) => c.charCodeAt(0))
  outer: for (let i = b.indexOf(w[0]!, from); i >= 0; i = b.indexOf(w[0]!, i + 1)) {
    for (let k = 1; k < w.length; k++) if (b[i + k] !== w[k]) continue outer
    return i
  }
  return -1
}

/** The places at which the file was saved before. Each of them ends a complete older file. */
export function saves(bytes: Uint8Array): number[] {
  const out: number[] = []
  for (let i = find(bytes, '%%EOF'); i >= 0; i = find(bytes, '%%EOF', i + 5)) out.push(i + 5)
  // A file made ready for the web has a mark near its start which is not a save.
  const linear = find(bytes.subarray(0, 2048), '/Linearized') >= 0
  return out.slice(linear ? 1 : 0, -1)
}

const linesOf = (doc: PDFDocument): string[] => {
  const fonts = new Map<PDFDict, Font>()
  return doc.getPages().flatMap((p) => sayWords(wordsOf(readPage(doc, p, fonts).glyphs)).split('\n'))
}

/** Lines that an older version inside of the file had and that the newest one does not have. */
async function older(bytes: Uint8Array, now: PDFDocument): Promise<Place[]> {
  const ends = saves(bytes)
  if (!ends.length) return []
  const said = new Set(linesOf(now).flatMap((l) => l.split(' ')))
  const out: Place[] = []
  for (const [i, end] of ends.slice(-6).entries()) {
    try {
      const doc = await PDFDocument.load(bytes.slice(0, end), { updateMetadata: false, ignoreEncryption: false })
      const lost = linesOf(doc).filter((l) => l.split(' ').some((w) => /[\p{L}\p{N}]{2}/u.test(w) && !said.has(w)))
      out.push({ kind: 'revision', name: `version ${i + 1} of ${ends.length + 1}`, text: lost.join('\n') })
    } catch {
      // Not a file of its own after all.
    }
  }
  return out
}

const infoOf = (doc: PDFDocument) => dictOf(doc.context.trailerInfo.Info ? doc.context.lookup(doc.context.trailerInfo.Info as PDFRef) : undefined)
const isWhite = (s: string | undefined): s is undefined => !s?.trim()

/** Form fields with what is written in them, and the fields above them, from which names and values come. */
export function fieldOf(widget: PDFDict): { name: string; value: string; top: PDFDict } {
  const names: string[] = []
  let value: string | undefined
  let top = widget
  for (let d: PDFDict | undefined = widget, k = 0; d && k < 20; d = getDict(d, 'Parent'), k++) {
    const t = textOf(get(d, 'T'))
    if (t) names.unshift(t)
    const v = get(d, 'V')
    value ??= textOf(v) ?? nameOf(v) ?? (v instanceof PDFStream ? new TextDecoder('latin1').decode(bytesOf(v) ?? undefined) : undefined)
    top = d
  }
  return { name: names.join('.'), value: value ?? '', top }
}

function* bookmarks(first: PDFDict | undefined, deep = 0): Generator<PDFDict> {
  const seen = new Set<PDFDict>()
  for (let d = first; d && !seen.has(d) && deep < 30; d = getDict(d, 'Next')) {
    seen.add(d)
    yield d
    yield* bookmarks(getDict(d, 'First'), deep + 1)
  }
}

function* treeOf(node: PDFObject | undefined, deep = 0): Generator<PDFDict> {
  if (deep > 200) return
  if (node instanceof PDFArray) for (const k of listOf(node)) yield* treeOf(k, deep + 1)
  else if (node instanceof PDFDict && !get(node, 'Obj')) {
    yield node
    yield* treeOf(get(node, 'K'), deep + 1)
  }
}

export async function placesOf(doc: PDFDocument, bytes: Uint8Array): Promise<Place[]> {
  const out: Place[] = await older(bytes, doc)
  const { catalog } = doc
  doc.getPages().forEach((p, page) => {
    for (const o of listOf(get(p.node, 'Annots'))) {
      const d = dictOf(o)
      const kind = nameOf(get(d, 'Subtype'))
      if (!d || kind === 'Popup') continue
      if (kind === 'Widget') {
        const { name, value } = fieldOf(d)
        if (nameOf(get(d, 'FT')) === 'Sig' || nameOf(get(getDict(d, 'Parent'), 'FT')) === 'Sig') out.push({ kind: 'signature', page, name: name || 'signature', text: '' })
        else if (!isWhite(value) && value !== 'Off') out.push({ kind: 'field', page, name, text: value })
        continue
      }
      const text = textOf(get(d, 'Contents')) ?? ''
      const by = textOf(get(d, 'T'))
      if (kind !== 'Link' && (!isWhite(text) || by)) out.push({ kind: 'note', page, name: by ? `note by ${by}` : 'note', text })
    }
    if (get(p.node, 'Thumb')) out.push({ kind: 'thumbnail', page, name: 'small picture of the page', text: '' })
  })
  for (const [k, v] of infoOf(doc)?.entries() ?? []) {
    const text = textOf(v instanceof PDFRef ? doc.context.lookup(v) : v)
    if (!isWhite(text) && !['CreationDate', 'ModDate', 'Producer', 'Creator', 'Trapped'].includes(k.decodeText())) out.push({ kind: 'title', name: k.decodeText(), text })
  }
  for (const b of bookmarks(getDict(getDict(catalog, 'Outlines'), 'First'))) {
    const text = textOf(get(b, 'Title'))
    if (!isWhite(text)) out.push({ kind: 'bookmark', name: 'bookmark', text })
  }
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    const d = dictOf(o)
    if (d && get(d, 'EF')) out.push({ kind: 'attachment', name: textOf(get(d, 'UF')) ?? textOf(get(d, 'F')) ?? 'attached file', text: '' })
    if (d && nameOf(get(d, 'S')) === 'JavaScript') out.push({ kind: 'script', name: 'program', text: textOf(get(d, 'JS')) ?? '' })
  }
  for (const e of treeOf(get(getDict(catalog, 'StructTreeRoot'), 'K'))) {
    const text = SAID.slice(0, 3).map((k) => textOf(get(e, k))).find((t) => !isWhite(t))
    if (text) out.push({ kind: 'alternative', name: 'text for reading aloud', text })
  }
  const groups = listOf(get(getDict(catalog, 'OCProperties'), 'OCGs'))
  const off = listOf(get(getDict(getDict(catalog, 'OCProperties'), 'D'), 'OFF'))
  for (const g of groups) if (off.includes(g)) out.push({ kind: 'layer', name: textOf(get(dictOf(g), 'Name')) ?? 'layer', text: '' })
  return out
}

export interface CleanOptions {
  /** Take away all notes, not only those under a bar. */
  notes: boolean
}

const flat = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
export const saysAny = (text: string, words: readonly string[]): boolean => {
  const t = flat(text)
  return words.some((w) => t.includes(flat(w)))
}

/** Takes away notes and fields that lie under a region. On a page that became a picture, all of them go. */
export function cleanNotes(doc: PDFDocument, page: PDFPage, regions: readonly Box[], moved: boolean, all: boolean, drawn: ReadonlyMap<number, readonly Box[]> = new Map()): number {
  const list = get(page.node, 'Annots')
  if (!(list instanceof PDFArray)) return 0
  let gone = 0
  for (let i = list.size() - 1; i >= 0; i--) {
    const d = dictOf(list.lookup(i))
    const kind = nameOf(get(d, 'Subtype'))
    const box = d ? rectOf(d) : undefined
    // What a note draws counts, not its frame: a stamp at the foot of a page can have a frame as large as the page.
    const under = box && (drawn.get(i) ?? [box]).some((b) => regions.some((r) => sizeOf(common(b, r)) > 0 || (b.x0 >= r.x0 && b.x1 <= r.x1 && b.y0 >= r.y0 && b.y1 <= r.y1)))
    // A link is a frame round words. Where the words of its line have moved, the frame shows where they were.
    const beside = moved && kind === 'Link' && box && regions.some((r) => box.y0 < r.y1 && box.y1 > r.y0)
    if (d && !under && !beside && !(all && kind !== 'Link' && kind !== 'Widget')) continue
    if (d && kind === 'Widget') dropField(doc, d)
    list.remove(i)
    gone++
  }
  return gone
}

function dropField(doc: PDFDocument, widget: PDFDict): void {
  const form = getDict(doc.catalog, 'AcroForm')
  const { top } = fieldOf(widget)
  const fields = get(form, 'Fields')
  if (fields instanceof PDFArray) for (let i = fields.size() - 1; i >= 0; i--) if (dictOf(fields.lookup(i)) === top) fields.remove(i)
  for (let d: PDFDict | undefined = widget, k = 0; d && k < 20; k++) {
    const up: PDFDict | undefined = getDict(d, 'Parent')
    for (const key of ['V', 'DV', 'RV', 'TU', 'AP', 'MK']) d.delete(N(key))
    d = up
  }
}

/** Everything that is not on a page. Texts that repeat one of the cut words go, and the parts that nobody sees go in any case. */
export function cleanFile(doc: PDFDocument, words: readonly string[], cutPages: ReadonlySet<PDFRef>): number {
  const { catalog, context } = doc
  let gone = 0
  for (const k of ['Metadata', 'PieceInfo', 'OpenAction', 'AA', 'SpiderInfo', 'Legal', 'Perms', 'DSS', 'Collection', 'AF', 'Threads']) catalog.delete(N(k))
  delete context.trailerInfo.Info
  delete context.trailerInfo.ID
  const names = getDict(catalog, 'Names')
  for (const k of ['EmbeddedFiles', 'JavaScript', 'XFAImages', 'AP', 'Renditions']) names?.delete(N(k))
  const form = getDict(catalog, 'AcroForm')
  form?.delete(N('XFA'))
  form?.delete(N('SigFlags'))

  for (const page of doc.getPages()) {
    for (const k of ['Metadata', 'PieceInfo', 'Thumb', 'AA', 'B', 'LastModified', 'SeparationInfo', 'AF']) page.node.delete(N(k))
    const list = get(page.node, 'Annots')
    if (!(list instanceof PDFArray)) continue
    for (let i = list.size() - 1; i >= 0; i--) {
      const d = dictOf(list.lookup(i))
      if (!d) continue
      const kind = nameOf(get(d, 'Subtype'))
      const { value } = kind === 'Widget' ? fieldOf(d) : { value: '' }
      const target = textOf(get(getDict(d, 'A'), 'URI')) ?? ''
      const said = [value, target, textOf(get(d, 'Contents')) ?? '', textOf(get(d, 'TU')) ?? ''].join(' ')
      if (kind === 'FileAttachment' || (words.length && saysAny(decodeURIComponentSafe(said), words))) {
        if (kind === 'Widget') dropField(doc, d)
        list.remove(i)
        if (kind !== 'Popup') gone++
        continue
      }
      for (const k of ['AA', 'RC', 'PieceInfo', 'AF']) d.delete(N(k))
      const action = nameOf(get(getDict(d, 'A'), 'S'))
      if (action && !['URI', 'GoTo', 'Named'].includes(action)) d.delete(N('A'))
    }
  }
  for (const b of bookmarks(getDict(getDict(catalog, 'Outlines'), 'First'))) if (saysAny(textOf(get(b, 'Title')) ?? '', words)) b.set(N('Title'), PDFString.of('(redacted)'))
  const tree = getDict(catalog, 'StructTreeRoot')
  for (const e of treeOf(get(tree, 'K'))) {
    const pg = e.get(N('Pg'))
    const near = pg instanceof PDFRef ? cutPages.has(pg) : cutPages.size > 0
    for (const k of SAID) if (get(e, k) && (near || saysAny(textOf(get(e, k)) ?? '', words))) e.delete(N(k))
  }
  // Names of places to jump to are often made from headings.
  const dests = getDict(catalog, 'Dests')
  for (const [k] of dests?.entries() ?? []) if (saysAny(k.decodeText(), words)) dests!.delete(k)
  return gone
}
const decodeURIComponentSafe = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** Goes through every text of the file that is not on a page, and takes the cut words out of those that remain: names of layers, of places to jump to, of fields. */
export function scrub(doc: PDFDocument, words: readonly string[]): number {
  const { context } = doc
  const list = words.filter(longEnough)
  let changed = 0
  const bad = (o: PDFObject | undefined) => (o instanceof PDFString || o instanceof PDFHexString) && saysAny(textOf(o) ?? '', list)
  const visit = (o: PDFObject): void => {
    if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) {
        const x = o.get(i)
        if (bad(x)) {
          o.set(i, PDFString.of('(redacted)'))
          changed++
        } else if (!(x instanceof PDFRef)) visit(x)
      }
    } else if (o instanceof PDFDict) {
      for (const [k, v] of o.entries()) {
        if (['Metadata', 'PieceInfo'].includes(k.decodeText())) o.delete(k)
        else if (bad(v)) {
          o.set(k, PDFString.of('(redacted)'))
          changed++
        } else if (!(v instanceof PDFRef)) visit(v)
      }
    } else if (o instanceof PDFStream) visit(o.dict)
  }
  for (const [ref, o] of context.enumerateIndirectObjects()) {
    if (bad(o)) {
      context.assign(ref, PDFString.of('(redacted)'))
      changed++
    } else visit(o)
  }
  // The second reading of a part of a page can repeat a word that is cut on another page.
  for (const page of doc.getPages()) {
    const contents = page.node.get(N('Contents'))
    const { bytes, broken } = contentOf(context, contents instanceof PDFRef ? context.lookup(contents) : contents)
    if (broken || !SAID.some((k) => find(bytes, `/${k}`) >= 0)) continue
    const ops = readOps(bytes)
    const parts: Uint8Array[] = []
    let touched = false
    for (const o of ops) {
      const d = o.args[1]
      const says = o.op === 'BDC' && d instanceof Map && SAID.some((k) => isBytes(d.get(k)) && saysAny(textOf(PDFHexString.of(write(d.get(k)!).slice(1, -1))) ?? '', list))
      touched ||= says
      parts.push(says ? new TextEncoder().encode(`${write(o.args[0]!)} ${write(new Map([...(d as Dict)].filter(([k]) => !SAID.includes(k))))} BDC`) : bytes.subarray(o.from, o.to))
    }
    if (!touched) continue
    changed++
    page.node.set(N('Contents'), context.register(pack(context, lines(parts), context.obj({}) as PDFDict)))
  }
  return changed
}

const hexOf = (v: number, size: number) => v.toString(16).padStart(size * 2, '0')
const unicodeHex = (s: string) => Array.from({ length: s.length }, (_, i) => hexOf(s.charCodeAt(i), 2)).join('')

/** Makes the fonts forget letters that no page uses any more. Gives back letters that only the cut words had and that a font still holds. */
export function cleanFonts(doc: PDFDocument, before: ReadonlyMap<PDFDict, ReadonlySet<number>>): string[] {
  const { context } = doc
  // A page that is not understood may use any letter. Then nothing is taken out, and what may be left is told.
  let sure = true
  const used = new Map<PDFDict, Map<number, number>>()
  const cache = new Map<PDFDict, Font>()
  for (const p of doc.getPages()) {
    const page = readPage(doc, p, cache)
    if (page.strange.size) sure = false
    const dictOfFont = new Map([...cache].map(([d, f]) => [f, d]))
    for (const g of page.glyphs) {
      const d = dictOfFont.get(g.show.font)!
      used.set(d, (used.get(d) ?? new Map()).set(g.code, g.size))
    }
  }
  const left = new Set<string>()
  // One font program may serve several fonts of the file.
  const programs = new Map<PDFStream, { gids: Set<number>; certain: boolean; holders: PDFDict[]; lost: Set<string> }>()
  for (const [font, codes] of before) {
    const now = used.get(font) ?? new Map<number, number>()
    const composite = nameOf(get(font, 'Subtype')) === 'Type0'
    const child = composite ? dictOf(listOf(get(font, 'DescendantFonts'))[0]) : font
    const info = getDict(child, 'FontDescriptor')
    const reader = fontOf(font)
    const letter = (c: number) => reader.read(composite ? Uint8Array.of(c >> 8, c & 255) : Uint8Array.of(c))[0]?.text ?? ''
    const lost = [...codes].filter((c) => !now.has(c))
    const unicode = bytesOf(get(font, 'ToUnicode'))
    if (sure && unicode && lost.length) {
      const map = readCMap(unicode).text
      const size = composite ? 2 : 1
      const rows = [...map].filter(([c]) => now.has(c)).map(([c, t]) => `<${hexOf(c, now.get(c) ?? size)}> <${unicodeHex(t)}>`)
      let text = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /U def /CMapType 2 def\n1 begincodespacerange <${'00'.repeat(size)}> <${'ff'.repeat(size)}> endcodespacerange\n`
      for (let i = 0; i < rows.length; i += 100) text += `${Math.min(100, rows.length - i)} beginbfchar\n${rows.slice(i, i + 100).join('\n')}\nendbfchar\n`
      font.set(N('ToUnicode'), context.register(pack(context, new TextEncoder().encode(`${text}endcmap end end`), context.obj({}) as PDFDict)))
    }
    if (sure && !composite && get(font, 'Widths') && lost.length) {
      const first = numberOf(get(font, 'FirstChar')) ?? 0
      font.set(N('Widths'), context.obj(listOf(get(font, 'Widths')).map((w, i) => (now.has(first + i) ? (numberOf(w) ?? 0) : 0))))
    }
    if (sure && composite && child && get(child, 'W') && lost.length && nameOf(get(font, 'Encoding')) === 'Identity-H') child.set(N('W'), context.obj([...now.keys()].sort((a, b) => a - b).flatMap((c) => [c, [Math.round(reader.widthOf(c) * 1e6) / 1e3]])))
    info?.delete(N('CharSet'))
    info?.delete(N('CIDSet'))

    const program = ['FontFile2', 'FontFile3', 'FontFile'].map((k) => get(info, k)).find((x) => x instanceof PDFStream)
    if (!program || !info) continue
    const entry = programs.get(program) ?? { gids: new Set<number>(), certain: sure, holders: [], lost: new Set<string>() }
    programs.set(program, entry)
    entry.holders.push(info)
    for (const c of lost) entry.lost.add(letter(c))
    if (composite) {
      const toGid = get(child, 'CIDToGIDMap')
      const table = bytesOf(toGid)
      if (nameOf(get(font, 'Encoding')) !== 'Identity-H' || (toGid && !table && nameOf(toGid) !== 'Identity')) entry.certain = false
      for (const c of now.keys()) entry.gids.add(table ? (table[2 * c] ?? 0) * 256 + (table[2 * c + 1] ?? 0) : c)
    } else {
      const bytes = get(info, 'FontFile2') ? bytesOf(program) : null
      const look = bytes && cmapOf(bytes)
      if (!look || get(dictOf(get(font, 'Encoding')), 'Differences')) entry.certain = false
      else
        for (const c of now.keys()) {
          const gids = look(c, letter(c).codePointAt(0) ?? c)
          if (gids.includes(-1) || gids.every((g) => g === 0)) entry.certain = false
          for (const g of gids) entry.gids.add(g)
        }
    }
  }
  for (const [program, { gids, certain, holders, lost }] of programs) {
    if (!lost.size) continue
    const bytes = bytesOf(program)
    const done = certain && holders.every((h) => get(h, 'FontFile2') === program) && bytes ? emptyGlyphs(bytes, gids) : null
    if (!done) {
      for (const l of lost) if (l.trim()) left.add(l)
      continue
    }
    const d = context.obj({ Length1: done.bytes.length }) as PDFDict
    const ref = context.register(pack(context, done.bytes, d))
    for (const h of holders) h.set(N('FontFile2'), ref)
  }
  return [...left].sort()
}

/** Codes that each font of the file is asked for. */
export function codesOf(pages: readonly { glyphs: readonly { show: { font: Font }; code: number }[] }[], fonts: ReadonlyMap<PDFDict, Font>): Map<PDFDict, Set<number>> {
  const dicts = new Map([...fonts].map(([d, f]) => [f, d]))
  const out = new Map<PDFDict, Set<number>>()
  for (const p of pages)
    for (const g of p.glyphs) {
      const d = dicts.get(g.show.font)!
      out.set(d, (out.get(d) ?? new Set()).add(g.code))
    }
  return out
}

/** Deletes every object that cannot be reached from the start of the file. Saving would otherwise carry them along. */
export function sweep(doc: PDFDocument): number {
  const { context } = doc
  // Space that is held for pages that were removed before.
  const seen = new Set<string>()
  const stack: PDFObject[] = [context.trailerInfo.Root as PDFObject]
  while (stack.length) {
    const o = stack.pop()!
    if (o instanceof PDFRef) {
      if (seen.has(o.tag)) continue
      seen.add(o.tag)
      const x = context.lookup(o)
      if (x) stack.push(x)
    } else if (o instanceof PDFArray) stack.push(...o.asArray())
    else if (o instanceof PDFDict) for (const [k, v] of o.entries()) (k === PDFName.of('Parent') && !(v instanceof PDFRef)) || stack.push(v)
    else if (o instanceof PDFStream) stack.push(o.dict)
  }
  let gone = 0
  for (const [ref] of context.enumerateIndirectObjects())
    if (!seen.has(ref.tag)) {
      context.delete(ref)
      gone++
    }
  return gone
}

/**
 * Looks for words outside of the pages: in every text of every object, and in every stream that is neither a page, a drawing, a picture nor
 * a font. Capitals do not matter. The text on the pages is checked by reading the pages.
 */
export function traces(doc: PDFDocument, words: readonly string[]): string[] {
  const { context } = doc
  const found = new Set<string>()
  const targets = words.filter(longEnough).map((w) => [w, flat(w)] as const)
  const look = (text: string) => {
    const t = flat(text)
    for (const [w, f] of targets) if (t.includes(f)) found.add(w)
  }
  const drawn = new Set<PDFObject | undefined>()
  const draws = (o: PDFObject | undefined) => {
    const x = o instanceof PDFRef ? context.lookup(o) : o
    if (x instanceof PDFArray) x.asArray().forEach(draws)
    else drawn.add(x)
  }
  for (const p of doc.getPages()) draws(p.node.get(N('Contents')))
  const visit = (o: PDFObject): void => {
    if (o instanceof PDFString || o instanceof PDFHexString) look(textOf(o) ?? '')
    else if (o instanceof PDFArray) o.asArray().forEach(visit)
    else if (o instanceof PDFDict) {
      for (const [, g] of getDict(o, 'CharProcs')?.entries() ?? []) draws(g)
      o.entries().forEach(([, v]) => visit(v))
    } else if (o instanceof PDFStream) {
      visit(o.dict)
      const kind = nameOf(get(o.dict, 'Subtype')) ?? ''
      if (/^(Image|Type1C|CIDFontType0C|OpenType)$/.test(kind) || get(o.dict, 'Length1')) return
      const b = bytesOf(o)
      if (!b) return
      if (drawn.has(o) || kind === 'Form') {
        // Texts that a drawing carries beside what it paints.
        for (const op of readOps(b)) {
          const d = op.args[1]
          if (op.op === 'BDC' && d instanceof Map) for (const v of d.values()) if (isBytes(v)) look(textOf(PDFHexString.of(write(v).slice(1, -1))) ?? '')
        }
      } else look(new TextDecoder('latin1').decode(b).replace(/\/[^\s/<>[\]()]+/g, ' '))
    }
  }
  for (const [, o] of context.enumerateIndirectObjects()) if (o instanceof PDFDict) for (const [, g] of getDict(o, 'CharProcs')?.entries() ?? []) draws(g)
  for (const [, o] of context.enumerateIndirectObjects()) visit(o)
  return [...found]
}

export type { PDFContext }
