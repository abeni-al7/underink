// What the codes in a text command mean: which letter, and how wide.

import { Encodings, Font as Standard, FontNames } from '@pdf-lib/standard-fonts'
import { PDFDict, PDFStream, PDFArray, PDFName } from '@cantoo/pdf-lib'
import { bytesOf, dictOf, get, getDict, listOf, nameOf, numberOf, numbersOf } from './pdf.ts'
import { Lexer, isBytes } from './tokens.ts'

export interface Code {
  code: number
  /** Bytes that the code takes up. */
  size: number
  /** In parts of the font size. */
  width: number
  /** The letters it stands for. Empty when the file does not say. */
  text: string
}

export interface Font {
  name: string
  ascent: number
  descent: number
  /** Written from top to bottom, or coded in a way that is not understood here. Such pages are not cut, they become pictures. */
  strange: boolean
  /** Letters drawn by commands instead of outlines. */
  drawn: boolean
  read(bytes: Uint8Array): Code[]
  widthOf(code: number): number
}

const MAC = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»…\u00a0ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\uf8ffÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ'
const STANDARD: Record<number, string> = Object.fromEntries(
  '39’ 96‘ 161¡ 162¢ 163£ 164⁄ 165¥ 166ƒ 167§ 168¤ 169\' 170“ 171« 172‹ 173› 174ﬁ 175ﬂ 177– 178† 179‡ 180· 182¶ 183• 184‚ 185„ 186” 187» 188… 189‰ 191¿ 193` 194´ 195ˆ 196˜ 197¯ 198˘ 199˙ 200¨ 202˚ 203¸ 205˝ 206˛ 207ˇ 208— 225Æ 227ª 232Ł 233Ø 234Œ 235º 241æ 245ı 248ł 249ø 250œ 251ß'
    .split(' ')
    .map((x) => [Number.parseInt(x), x.replace(/^\d+/, '')]),
)
const WIN: Record<number, string> = {}
const NAMES = new Map<string, string>([
  ['ff', 'ff'],
  ['fi', 'fi'],
  ['fl', 'fl'],
  ['ffi', 'ffi'],
  ['ffl', 'ffl'],
  ['f_f', 'ff'],
  ['f_i', 'fi'],
  ['f_l', 'fl'],
  ['nbspace', ' '],
  ['nonbreakingspace', ' '],
  ['sfthyphen', '-'],
  ['minus', '−'],
  ['fraction', '⁄'],
  ['Lslash', 'Ł'],
  ['lslash', 'ł'],
  ['dotlessi', 'ı'],
])
const NAME_OF = new Map<string, string>()
for (const cp of Encodings.WinAnsi.supportedCodePoints) {
  const { code, name } = Encodings.WinAnsi.encodeUnicodeCodePoint(cp)
  WIN[code] ??= String.fromCodePoint(cp)
  if (!NAMES.has(name)) NAMES.set(name, String.fromCodePoint(cp))
  NAME_OF.set(String.fromCodePoint(cp), name)
}
WIN[160] = ' '
WIN[173] = '-'

function letterOf(glyph: string): string {
  const known = NAMES.get(glyph) ?? NAMES.get(glyph.split('.')[0]!)
  if (known) return known
  const uni = /^uni([0-9A-F]{4})/.exec(glyph)?.[1] ?? /^u([0-9A-F]{4,6})$/.exec(glyph)?.[1]
  if (uni) return String.fromCodePoint(Math.min(0x10ffff, Number.parseInt(uni, 16)))
  return glyph.length === 1 ? glyph : ''
}

/** In fonts that only number their letters, the third one is the space by old custom. */
const orSpace = (text: string, code: number, width: number) => text || (code === 3 && width > 0.19 && width < 0.36 ? ' ' : '')

/** The letters of a ligature apart, and spaces of all kinds as a space. */
const plain = (s: string) => s.normalize('NFKC').replace(/[\u0000-\u001f\u007f\u00ad\ufffd\uf8ff]/g, (c) => (c === '\u00ad' ? '-' : '')).replace(/\s/g, ' ')

const big = (b: Uint8Array) => b.reduce((n, c) => n * 256 + c, 0)
const utf16 = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b[i]! * 256 + b[i + 1]!)
  return b.length === 1 ? String.fromCharCode(b[0]!) : s
}

interface CMap {
  /** Code lengths in bytes, with the codes that have that length. */
  spaces: { size: number; from: number; to: number }[]
  text: Map<number, string>
  cid: Map<number, number>
  ranges: { from: number; to: number; cid: number }[]
}

export function readCMap(bytes: Uint8Array): CMap {
  const out: CMap = { spaces: [], text: new Map(), cid: new Map(), ranges: [] }
  const lex = new Lexer(bytes)
  let stack: unknown[] = []
  for (let t = lex.next(); t !== undefined; t = lex.next()) {
    const word = typeof t === 'object' && t !== null && 'word' in t ? t.word : null
    if (word === null) {
      stack.push(t)
      continue
    }
    const b = stack.filter((x) => isBytes(x as never) || Array.isArray(x) || typeof x === 'number') as (Uint8Array | Uint8Array[] | number)[]
    if (word === 'endcodespacerange') for (let i = 0; i + 1 < b.length; i += 2) out.spaces.push({ size: (b[i] as Uint8Array).length, from: big(b[i] as Uint8Array), to: big(b[i + 1] as Uint8Array) })
    if (word === 'endbfchar') for (let i = 0; i + 1 < b.length; i += 2) if (isBytes(b[i + 1] as never)) out.text.set(big(b[i] as Uint8Array), utf16(b[i + 1] as Uint8Array))
    if (word === 'endbfrange')
      for (let i = 0; i + 2 < b.length; i += 3) {
        const [from, to, what] = [big(b[i] as Uint8Array), big(b[i + 1] as Uint8Array), b[i + 2]!]
        for (let c = from; c <= Math.min(to, from + 65535); c++) {
          if (Array.isArray(what)) {
            if (what[c - from]) out.text.set(c, utf16(what[c - from]!))
          } else if (typeof what !== 'number') {
            const s = utf16(what)
            out.text.set(c, s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) + c - from))
          }
        }
      }
    if (word === 'endcidchar') for (let i = 0; i + 1 < b.length; i += 2) out.cid.set(big(b[i] as Uint8Array), b[i + 1] as number)
    if (word === 'endcidrange') for (let i = 0; i + 2 < b.length; i += 3) out.ranges.push({ from: big(b[i] as Uint8Array), to: big(b[i + 1] as Uint8Array), cid: b[i + 2] as number })
    // Whatever a block holds comes after its "begin", so the count in front of it is dropped here.
    stack = []
  }
  return out
}

const STANDARDS: [RegExp, string][] = [
  [/(courier|mono|consol)/i, 'Courier'],
  [/(times|serif|roman|georgia|garamond|cambria|book)/i, 'Times'],
  [/symbol/i, 'Symbol'],
  [/dingbat/i, 'ZapfDingbats'],
]
function standardFor(name: string): Standard {
  const family = STANDARDS.find(([r]) => r.test(name))?.[1] ?? 'Helvetica'
  const bold = /bold|black|heavy/i.test(name)
  const slant = /italic|oblique/i.test(name)
  const full =
    family === 'Symbol' || family === 'ZapfDingbats'
      ? family
      : family === 'Times'
        ? `Times-${bold ? (slant ? 'BoldItalic' : 'Bold') : slant ? 'Italic' : 'Roman'}`
        : `${family}${bold || slant ? '-' : ''}${bold ? 'Bold' : ''}${slant ? 'Oblique' : ''}`
  return Standard.load(full as FontNames)
}

function simple(font: PDFDict, name: string): Font {
  const info = getDict(font, 'FontDescriptor')
  const subtype = nameOf(get(font, 'Subtype'))
  const drawn = subtype === 'Type3'
  const first = numberOf(get(font, 'FirstChar')) ?? 0
  const widths = numbersOf(get(font, 'Widths'))
  const missing = numberOf(get(info, 'MissingWidth')) ?? 0
  const encoding = get(font, 'Encoding')
  const base = nameOf(encoding) ?? nameOf(get(dictOf(encoding), 'BaseEncoding')) ?? (subtype === 'TrueType' ? 'WinAnsiEncoding' : 'StandardEncoding')
  const letters: string[] = Array.from({ length: 256 }, (_, c) => {
    if (c >= 32 && c < 127 && !(base === 'StandardEncoding' && STANDARD[c])) return String.fromCharCode(c)
    return (base === 'MacRomanEncoding' ? (c > 127 ? [...MAC][c - 128] : '') : base === 'WinAnsiEncoding' ? WIN[c] : STANDARD[c]) ?? ''
  })
  const glyphs: (string | undefined)[] = []
  let code = 0
  for (const d of listOf(get(dictOf(encoding), 'Differences'))) {
    const n = numberOf(d)
    if (n !== undefined) code = n
    else if (d instanceof PDFName) {
      glyphs[code] = d.decodeText()
      letters[code++] = letterOf(d.decodeText())
    }
  }
  const unicode = bytesOf(get(font, 'ToUnicode'))
  const map = unicode && readCMap(unicode).text
  const standard = widths.length ? null : standardFor(name)
  const scale = drawn ? Math.abs(numbersOf(get(font, 'FontMatrix'))[0] ?? 0.001) : 0.001
  const widthOf = (c: number) => {
    if (!standard) return (widths[c - first] ?? missing) * scale
    const glyph = glyphs[c] ?? NAME_OF.get(letters[c]!)
    return ((glyph && standard.getWidthOfGlyph(glyph)) || 500) / 1000
  }
  return {
    name,
    drawn,
    strange: false,
    ascent: (numberOf(get(info, 'Ascent')) || 750) / 1000,
    descent: (numberOf(get(info, 'Descent')) || -220) / 1000,
    widthOf,
    read: (bytes) => Array.from(bytes, (c) => ({ code: c, size: 1, width: widthOf(c), text: orSpace(plain(map?.get(c) ?? letters[c]!), c, widthOf(c)) })),
  }
}

function composite(font: PDFDict, name: string): Font {
  const child = dictOf(listOf(get(font, 'DescendantFonts'))[0])
  const info = getDict(child, 'FontDescriptor')
  const encoding = get(font, 'Encoding')
  const how = nameOf(encoding)
  const own = encoding instanceof PDFStream ? bytesOf(encoding) : null
  const cmap = own && readCMap(own)
  const strange = !(how === 'Identity-H' || (cmap && cmap.spaces.length && !getDict(encoding as never, 'UseCMap')))
  const unicode = bytesOf(get(font, 'ToUnicode'))
  const map = unicode && readCMap(unicode).text
  const usual = numberOf(get(child, 'DW')) ?? 1000
  const widths = new Map<number, number>()
  const w = listOf(get(child, 'W'))
  for (let i = 0; i < w.length; ) {
    const from = numberOf(w[i]) ?? 0
    const next = w[i + 1]
    if (next instanceof PDFArray) {
      numbersOf(next).forEach((v, k) => widths.set(from + k, v))
      i += 2
    } else {
      const to = numberOf(next) ?? from
      for (let c = from; c <= Math.min(to, from + 65535); c++) widths.set(c, numberOf(w[i + 2]) ?? usual)
      i += 3
    }
  }
  const cidOf = (code: number) => {
    if (!cmap) return code
    const r = cmap.ranges.find((x) => code >= x.from && code <= x.to)
    return cmap.cid.get(code) ?? (r ? r.cid + code - r.from : 0)
  }
  const widthOf = (code: number) => (widths.get(cidOf(code)) ?? usual) / 1000
  const sizes = cmap ? [...new Set(cmap.spaces.map((s) => s.size))].sort() : [2]
  return {
    name,
    drawn: false,
    strange,
    ascent: (numberOf(get(info, 'Ascent')) || 800) / 1000,
    descent: (numberOf(get(info, 'Descent')) || -220) / 1000,
    widthOf,
    read(bytes) {
      const out: Code[] = []
      for (let i = 0; i < bytes.length; ) {
        let [size, code] = [Math.min(sizes[0]!, bytes.length - i), 0]
        for (const n of sizes) {
          code = big(bytes.subarray(i, i + n))
          if (!cmap || cmap.spaces.some((s) => s.size === n && code >= s.from && code <= s.to)) {
            size = Math.min(n, bytes.length - i)
            break
          }
        }
        out.push({ code, size, width: widthOf(code), text: orSpace(plain(map?.get(code) ?? ''), code, widthOf(code)) })
        i += size
      }
      return out
    },
  }
}

export function fontOf(font: PDFDict): Font {
  const name = (nameOf(get(font, 'BaseFont')) ?? nameOf(get(font, 'Name')) ?? 'no name').replace(/^[A-Z]{6}\+/, '')
  return nameOf(get(font, 'Subtype')) === 'Type0' ? composite(font, name) : simple(font, name)
}
