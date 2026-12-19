// Pictures inside of the file: taking the packing off, painting parts black, packing again.

import { PDFDict, PDFHexString, PDFName, PDFRawStream, PDFStream, PDFString, type PDFContext } from '@cantoo/pdf-lib'
import { zlibSync } from 'fflate'
import { bytesOf, dictOf, get, listOf, nameOf, numberOf, numbersOf, N } from './pdf.ts'
import type { Box } from './walk.ts'

export function pack(context: PDFContext, bytes: Uint8Array, dict: PDFDict): PDFRawStream {
  const packed = zlibSync(bytes, { level: 6 })
  dict.set(N('Filter'), N('FlateDecode'))
  dict.set(N('Length'), context.obj(packed.length))
  return PDFRawStream.of(dict, packed)
}

/** Undoes the differences between rows that some writers store in place of the values. */
export function unpredict(bytes: Uint8Array, parms: PDFDict | undefined): Uint8Array | null {
  const kind = numberOf(get(parms, 'Predictor')) ?? 1
  if (kind === 1) return bytes
  const colours = numberOf(get(parms, 'Colors')) ?? 1
  const bits = numberOf(get(parms, 'BitsPerComponent')) ?? 8
  const columns = numberOf(get(parms, 'Columns')) ?? 1
  const step = Math.max(1, (colours * bits) >> 3)
  const row = Math.ceil((colours * bits * columns) / 8)
  if (kind === 2) {
    if (bits !== 8) return null
    const out = bytes.slice()
    for (let i = 0; i < out.length; i++) if (i % row >= step) out[i] = (out[i]! + out[i - step]!) & 255
    return out
  }
  const rows = Math.floor(bytes.length / (row + 1))
  const out = new Uint8Array(rows * row)
  for (let y = 0; y < rows; y++) {
    const how = bytes[y * (row + 1)]!
    for (let x = 0; x < row; x++) {
      const a = x >= step ? out[y * row + x - step]! : 0
      const b = y ? out[(y - 1) * row + x]! : 0
      const c = y && x >= step ? out[(y - 1) * row + x - step]! : 0
      const p = a + b - c
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
      const guess = how === 1 ? a : how === 2 ? b : how === 3 ? (a + b) >> 1 : how === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0
      out[y * row + x] = (bytes[y * (row + 1) + 1 + x]! + guess) & 255
    }
  }
  return out
}

export interface Raster {
  width: number
  height: number
  /** Four bytes for each pixel. */
  data: Uint8ClampedArray | Uint8Array
}
/** What the machine round this code can do with JPEG pictures. */
export interface Jpeg {
  read(bytes: Uint8Array): Promise<Raster | null>
  write(r: Raster): Promise<Uint8Array>
}

const ONLY_BYTES = new Set(['FlateDecode', 'Fl', 'LZWDecode', 'LZW', 'ASCII85Decode', 'A85', 'ASCIIHexDecode', 'AHx', 'RunLengthDecode', 'RL'])

/** Corners in pixels. Every pixel that is touched at all counts. */
const inPixels = (p: Box, w: number, h: number) => ({ x0: Math.max(0, Math.floor(p.x0 * w + 1e-6)), x1: Math.min(w, Math.ceil(p.x1 * w - 1e-6)), y0: Math.max(0, Math.floor(p.y0 * h + 1e-6)), y1: Math.min(h, Math.ceil(p.y1 * h - 1e-6)) })

/** Sets the samples of a part to one value each. */
function fill(data: Uint8Array, w: number, h: number, bits: number, values: readonly number[], parts: readonly Box[]): void {
  const row = Math.ceil((w * bits * values.length) / 8)
  for (const part of parts) {
    const { x0, x1, y0, y1 } = inPixels(part, w, h)
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++)
        values.forEach((v, k) => {
          const bit = (x * values.length + k) * bits
          const at = y * row + (bit >> 3)
          if (bits === 8) data[at] = v
          else if (bits === 16) data[at] = data[at + 1] = v
          else {
            const shift = 8 - bits - (bit & 7)
            const mask = ((1 << bits) - 1) << shift
            data[at] = (data[at]! & ~mask) | ((v << shift) & mask)
          }
        })
  }
}

/** The sample values that look black, or null when the kind of colour is not known. */
function blackOf(dict: PDFDict, bits: number): number[] | null {
  const top = bits === 16 ? 255 : (1 << bits) - 1
  const decode = numbersOf(get(dict, 'Decode'))
  const turned = (v: number[]) => v.map((x, k) => (decode.length && decode[2 * k]! > decode[2 * k + 1]! ? top - x : x))
  if (String(get(dict, 'ImageMask')) === 'true') return turned([0])
  const space = get(dict, 'ColorSpace')
  const list = listOf(space)
  const kind = nameOf(space) ?? nameOf(list[0])
  if (kind === 'DeviceGray' || kind === 'CalGray' || kind === 'G') return turned([0])
  if (kind === 'DeviceRGB' || kind === 'CalRGB' || kind === 'RGB') return turned([0, 0, 0])
  if (kind === 'DeviceCMYK' || kind === 'CMYK') return turned([0, 0, 0, top])
  if (kind === 'ICCBased') {
    const n = numberOf(get(dictOf(list[1]), 'N'))
    return n === 1 ? turned([0]) : n === 3 ? turned([0, 0, 0]) : n === 4 ? turned([0, 0, 0, top]) : null
  }
  if (kind === 'Indexed' || kind === 'I') {
    const table = list[3] instanceof PDFStream ? bytesOf(list[3]) : list[3] instanceof PDFString || list[3] instanceof PDFHexString ? list[3].asBytes() : null
    const base = nameOf(list[1]) ?? nameOf(listOf(list[1])[0])
    const size = base === 'DeviceCMYK' ? 4 : base === 'DeviceGray' ? 1 : base === 'ICCBased' ? (numberOf(get(dictOf(listOf(list[1])[1]), 'N')) ?? 3) : 3
    if (!table || size === 4) return null
    let [best, least] = [0, Infinity]
    for (let i = 0; i <= Math.min(top, table.length / size - 1); i++) {
      const sum = table.subarray(i * size, i * size + size).reduce((s, v) => s + v, 0)
      if (sum < least) [best, least] = [i, sum]
    }
    // Without a black in its table, any single value will do: the bar is painted over it, and the place is flat.
    return [best]
  }
  return null
}

const copy = (context: PDFContext, d: PDFDict) => {
  const out = context.obj({}) as PDFDict
  for (const [k, v] of d.entries()) out.set(k, v)
  for (const k of ['Metadata', 'PieceInfo', 'OPI', 'Alternates', 'Measure', 'PtData']) out.delete(N(k))
  return out
}

/** Paints parts of a picture black, and the same parts of the mask that gives it its edges solid. */
export async function blackenPicture(context: PDFContext, stream: PDFStream, parts: readonly Box[], jpeg: Jpeg | null, solid = false): Promise<PDFRawStream | null> {
  const { dict } = stream
  const w = numberOf(get(dict, 'Width')) ?? 0
  const h = numberOf(get(dict, 'Height')) ?? 0
  const raw = get(dict, 'Filter')
  const filters = raw instanceof PDFName ? [raw.decodeText()] : listOf(raw).map((f) => nameOf(f) ?? '')
  if (!w || !h || !(stream instanceof PDFRawStream)) return null
  let out: PDFRawStream | null = null

  if (filters.every((f) => ONLY_BYTES.has(f))) {
    const parms = get(dict, 'DecodeParms') ?? get(dict, 'DP')
    const plain = bytesOf(stream)
    const data = plain && unpredict(plain, dictOf(parms) ?? dictOf(listOf(parms).at(-1)))
    const bits = String(get(dict, 'ImageMask')) === 'true' ? 1 : (numberOf(get(dict, 'BitsPerComponent')) ?? 8)
    const black = solid ? [(1 << Math.min(8, bits)) - 1] : blackOf(dict, bits)
    if (!data || !black || data.length < Math.ceil((w * bits * black.length) / 8) * h) return null
    const mine = data.slice()
    fill(mine, w, h, bits, black, parts)
    const d = copy(context, dict)
    d.delete(N('DecodeParms'))
    out = pack(context, mine, d)
  } else if (filters.at(-1) === 'DCTDecode' && filters.length === 1 && jpeg) {
    const space = get(dict, 'ColorSpace')
    const n = nameOf(space) === 'DeviceCMYK' ? 4 : numberOf(get(dictOf(listOf(space)[1]), 'N'))
    if (n === 4 || listOf(get(dict, 'Decode')).length) return null
    const seen = await jpeg.read(stream.getContents())
    if (!seen) return null
    for (const part of parts) {
      const { x0, x1, y0, y1 } = inPixels(part, seen.width, seen.height)
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) seen.data.set([solid ? 255 : 0, solid ? 255 : 0, solid ? 255 : 0, 255], (y * seen.width + x) * 4)
    }
    const d = copy(context, dict)
    d.set(N('Width'), context.obj(seen.width))
    d.set(N('Height'), context.obj(seen.height))
    // The colours that come back from the reader are those of a screen.
    d.set(N('ColorSpace'), N(solid ? 'DeviceGray' : 'DeviceRGB'))
    if (solid) {
      d.delete(N('DecodeParms'))
      out = pack(context, Uint8Array.from({ length: seen.width * seen.height }, (_, i) => seen.data[i * 4]!), d)
    } else {
      const bytes = await jpeg.write(seen)
      d.set(N('Filter'), N('DCTDecode'))
      d.delete(N('DecodeParms'))
      d.set(N('Length'), context.obj(bytes.length))
      out = PDFRawStream.of(d, bytes)
    }
  }
  if (!out) return null
  // A signature is often a black picture whose mask has the shape of the strokes.
  for (const key of ['SMask', 'Mask']) {
    const mask = get(dict, key)
    if (!(mask instanceof PDFStream)) continue
    const done = await blackenPicture(context, mask, parts, jpeg, key === 'SMask')
    if (!done) return null
    out.dict.set(N(key), context.register(done))
  }
  return out
}
