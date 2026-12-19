// Reads the drawing commands of a page. Every command keeps its place in the bytes, so that what is not changed can be copied as it is.

export type Arg = number | boolean | null | Name | Uint8Array | Arg[] | Dict
export interface Name {
  name: string
}
export type Dict = Map<string, Arg>

export interface Op {
  op: string
  args: Arg[]
  /** Where the command begins, its arguments included, and where it ends. */
  from: number
  to: number
}

export const isName = (a: Arg | undefined): a is Name => typeof a === 'object' && a !== null && 'name' in a
export const isBytes = (a: Arg | undefined): a is Uint8Array => a instanceof Uint8Array
export const num = (a: Arg | undefined): number => (typeof a === 'number' ? a : 0)

const SPACE = new Set([0, 9, 10, 12, 13, 32])
const DELIMITER = new Set([...'()<>[]{}/%'].map((c) => c.charCodeAt(0)))
const regular = (c: number | undefined) => c !== undefined && !SPACE.has(c) && !DELIMITER.has(c)
const hex = (c: number) => (c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1)
const ESCAPES: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, f: 12 }

/** Goes through bytes one object at a time. Also used for the tables that fonts carry, which are written in the same way. */
export class Lexer {
  at: number
  readonly b: Uint8Array
  constructor(bytes: Uint8Array, at = 0) {
    this.b = bytes
    this.at = at
  }

  skip(): void {
    for (;;) {
      const c = this.b[this.at]
      if (c === undefined) return
      if (SPACE.has(c)) this.at++
      else if (c === 37) while (this.at < this.b.length && this.b[this.at] !== 10 && this.b[this.at] !== 13) this.at++
      else return
    }
  }

  /** The next object, a word that is a command, or undefined at the end. */
  next(): Arg | { word: string } | undefined {
    this.skip()
    const { b } = this
    const c = b[this.at]
    if (c === undefined) return undefined
    if (c === 40) return this.#literal()
    if (c === 47) {
      this.at++
      let s = ''
      while (regular(b[this.at])) {
        const d = b[this.at++]!
        if (d === 35 && hex(b[this.at] ?? 0) >= 0 && hex(b[this.at + 1] ?? 0) >= 0) s += String.fromCharCode(hex(b[this.at++]!) * 16 + hex(b[this.at++]!))
        else s += String.fromCharCode(d)
      }
      return { name: s }
    }
    if (c === 60) return b[this.at + 1] === 60 ? this.#dict() : this.#hex()
    if (c === 91) {
      this.at++
      const out: Arg[] = []
      for (;;) {
        this.skip()
        if (b[this.at] === undefined) return out
        if (b[this.at] === 93) {
          this.at++
          return out
        }
        const a = this.next()
        if (a !== undefined && !(typeof a === 'object' && a !== null && 'word' in a)) out.push(a)
      }
    }
    if (!regular(c)) {
      this.at++
      return { word: String.fromCharCode(c) }
    }
    const from = this.at
    while (regular(b[this.at])) this.at++
    const word = String.fromCharCode(...b.subarray(from, Math.min(this.at, from + 64)))
    if (/^[+-]*(\d+\.?\d*|\.\d+)/.test(word)) {
      // Some writers put two signs, or a minus inside of a number. Readers take what comes before it.
      const n = Number.parseFloat(word.replace(/^([+-])[+-]+/, '$1'))
      return Number.isFinite(n) ? n : 0
    }
    if (word === '-' || word === '.' || word === '-.') return 0
    return word === 'true' ? true : word === 'false' ? false : word === 'null' ? null : { word }
  }

  #literal(): Uint8Array {
    const { b } = this
    const out: number[] = []
    let deep = 1
    this.at++
    while (this.at < b.length) {
      const c = b[this.at++]!
      if (c === 92) {
        const e = b[this.at++]
        if (e === undefined) break
        if (e >= 48 && e <= 55) {
          let v = e - 48
          for (let k = 0; k < 2 && b[this.at]! >= 48 && b[this.at]! <= 55; k++) v = v * 8 + b[this.at++]! - 48
          out.push(v & 255)
        } else if (e === 13) {
          if (b[this.at] === 10) this.at++
        } else if (e !== 10) out.push(ESCAPES[String.fromCharCode(e)] ?? e)
        continue
      }
      if (c === 40) deep++
      if (c === 41 && --deep === 0) break
      if (c === 13) {
        if (b[this.at] === 10) this.at++
        out.push(10)
      } else out.push(c)
    }
    return Uint8Array.from(out)
  }

  #hex(): Uint8Array {
    const { b } = this
    const digits: number[] = []
    this.at++
    while (this.at < b.length && b[this.at] !== 62) {
      const h = hex(b[this.at++]!)
      if (h >= 0) digits.push(h)
    }
    this.at++
    if (digits.length % 2) digits.push(0)
    return Uint8Array.from({ length: digits.length / 2 }, (_, i) => digits[2 * i]! * 16 + digits[2 * i + 1]!)
  }

  #dict(): Dict {
    const { b } = this
    const out: Dict = new Map()
    this.at += 2
    for (;;) {
      this.skip()
      if (b[this.at] === undefined) return out
      if (b[this.at] === 62) {
        this.at += 2
        return out
      }
      const key = this.next()
      this.skip()
      if (b[this.at] === 62) continue
      const value = this.next()
      if (typeof key === 'object' && key !== null && 'name' in key && value !== undefined && !(typeof value === 'object' && value !== null && 'word' in value)) out.set(key.name, value)
    }
  }
}

/** Where the data of an inline image ends: at the first EI that stands alone and is followed by something that can be a command. */
function imageEnd(b: Uint8Array, from: number): number {
  for (let i = from; i < b.length - 1; i++) {
    if (b[i] !== 69 || b[i + 1] !== 73 || !SPACE.has(b[i - 1]!) || (i + 2 < b.length && !SPACE.has(b[i + 2]!))) continue
    const after = b.subarray(i + 2, i + 22)
    if (after.every((c) => SPACE.has(c) ? c !== 0 : c > 31 && c < 127)) return i
  }
  return b.length
}

export function readOps(bytes: Uint8Array): Op[] {
  const lex = new Lexer(bytes)
  const out: Op[] = []
  let args: Arg[] = []
  let from = -1
  for (;;) {
    lex.skip()
    const at = lex.at
    const t = lex.next()
    if (t === undefined) return out
    if (from < 0) from = at
    if (!(typeof t === 'object' && t !== null && 'word' in t)) {
      args.push(t)
      continue
    }
    if (t.word === 'BI') {
      // An inline image: its settings, the data, and EI.
      const dict: Dict = new Map()
      for (;;) {
        const key = lex.next()
        if (key === undefined || (typeof key === 'object' && key !== null && 'word' in key)) break
        const value = lex.next()
        if (isName(key as Arg) && value !== undefined && !(typeof value === 'object' && value !== null && 'word' in value)) dict.set((key as Name).name, value)
      }
      const end = imageEnd(bytes, lex.at + 1)
      lex.at = Math.min(bytes.length, end + 2)
      out.push({ op: 'BI', args: [dict], from, to: lex.at })
    } else out.push({ op: t.word, args, from, to: lex.at })
    args = []
    from = -1
  }
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'))
export const write = (a: Arg): string => {
  if (typeof a === 'number') return String(Math.round(a * 10000) / 10000)
  if (a === null || typeof a === 'boolean') return String(a)
  if (isBytes(a)) return `<${Array.from(a, (c) => HEX[c]).join('')}>`
  if (Array.isArray(a)) return `[${a.map(write).join(' ')}]`
  if (isName(a)) return `/${a.name.replace(/[^!-~]|[#()<>[\]{}/%]/g, (c) => `#${HEX[c.charCodeAt(0) & 255]}`)}`
  return `<<${[...a].map(([k, v]) => `${write({ name: k })} ${write(v)}`).join(' ')}>>`
}
