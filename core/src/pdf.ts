// Small helpers round the object model of pdf-lib.

import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString, decodePDFRawStream, type PDFContext, type PDFObject } from '@cantoo/pdf-lib'

export const N = (name: string) => PDFName.of(name)

export const dictOf = (o: PDFObject | undefined): PDFDict | undefined => (o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : undefined)

/** Looks a key up and follows references. Broken references give undefined, as they do in readers. */
export function get(d: PDFDict | undefined, key: string): PDFObject | undefined {
  try {
    return d?.lookup(N(key)) ?? undefined
  } catch {
    return undefined
  }
}
export const getDict = (d: PDFDict | undefined, key: string): PDFDict | undefined => dictOf(get(d, key))
export const nameOf = (o: PDFObject | undefined): string | undefined => (o instanceof PDFName ? o.decodeText() : undefined)
export const numberOf = (o: PDFObject | undefined): number | undefined => (o instanceof PDFNumber ? o.asNumber() : undefined)
export const listOf = (o: PDFObject | undefined): PDFObject[] => (o instanceof PDFArray ? Array.from({ length: o.size() }, (_, i) => o.lookup(i)!) : [])
export const numbersOf = (o: PDFObject | undefined): number[] => listOf(o).map((x) => numberOf(x) ?? 0)
export const textOf = (o: PDFObject | undefined): string | undefined => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : undefined)

/** The bytes of a stream with its compression taken off, or null when the kind of compression is one for pictures. */
export function bytesOf(o: PDFObject | undefined): Uint8Array | null {
  if (!(o instanceof PDFStream)) return null
  try {
    return o instanceof PDFRawStream ? decodePDFRawStream(o).decode() : o.getContents()
  } catch {
    return null
  }
}

/** The drawing commands of a page. They may be cut into several streams, at any place between two words. */
export function contentOf(context: PDFContext, contents: PDFObject | undefined): { bytes: Uint8Array; broken: boolean } {
  const all = contents instanceof PDFArray ? Array.from({ length: contents.size() }, (_, i) => contents.get(i)) : contents ? [contents] : []
  const parts = all.map((o) => bytesOf(o instanceof PDFRef ? context.lookup(o) : o))
  const out = new Uint8Array(parts.reduce((s, p) => s + (p?.length ?? 0) + 1, 0)).fill(10)
  let at = 0
  for (const p of parts) {
    if (p) out.set(p, at)
    at += (p?.length ?? 0) + 1
  }
  return { bytes: out, broken: parts.some((p) => !p) }
}
