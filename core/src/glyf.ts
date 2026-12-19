// Empties the outlines of letters that a font no longer needs. A letter that only the cut words had would give itself away.

/** Null when the font has no outlines of this kind, or is damaged. The table sizes stay as they are, so nothing else has to change. */
export function emptyGlyphs(font: Uint8Array, keep: ReadonlySet<number>): { bytes: Uint8Array; emptied: number } | null {
  try {
    const out = font.slice()
    const v = new DataView(out.buffer)
    const tables = new Map<string, { at: number; size: number; entry: number }>()
    for (let i = 0; i < v.getUint16(4); i++) {
      const entry = 12 + 16 * i
      tables.set(String.fromCharCode(...out.subarray(entry, entry + 4)), { at: v.getUint32(entry + 8), size: v.getUint32(entry + 12), entry })
    }
    const [glyf, loca, head, maxp] = ['glyf', 'loca', 'head', 'maxp'].map((t) => tables.get(t))
    if (!glyf || !loca || !head || !maxp) return null
    const long = v.getInt16(head.at + 50) === 1
    const count = v.getUint16(maxp.at + 4)
    const offset = (g: number) => (long ? v.getUint32(loca.at + 4 * g) : 2 * v.getUint16(loca.at + 2 * g))
    const glyphs = Array.from({ length: count }, (_, g) => out.slice(glyf.at + offset(g), glyf.at + offset(g + 1)))

    // Some letters are put together from others, which have to stay with them.
    const stay = new Set<number>([0])
    const visit = (g: number) => {
      if (g >= count || (stay.has(g) && g)) return
      stay.add(g)
      const d = glyphs[g]!
      const w = new DataView(d.buffer, d.byteOffset, d.byteLength)
      if (d.length < 12 || w.getInt16(0) >= 0) return
      for (let at = 10; at + 4 <= d.length; ) {
        const flags = w.getUint16(at)
        visit(w.getUint16(at + 2))
        at += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 64 ? 4 : flags & 128 ? 8 : 0)
        if (!(flags & 32)) break
      }
    }
    for (const g of keep) visit(g)

    let emptied = 0
    let at = 0
    const packed = new Uint8Array(glyf.size)
    const starts = glyphs.map((d, g) => {
      const start = at
      if (stay.has(g)) {
        packed.set(d, at)
        at += d.length + (d.length % 2)
      } else if (d.length) emptied++
      return start
    })
    starts.push(at)
    if (!emptied) return { bytes: font, emptied }
    out.set(packed, glyf.at)
    starts.forEach((s, g) => (long ? v.setUint32(loca.at + 4 * g, s) : v.setUint16(loca.at + 2 * g, s / 2)))
    v.setUint32(glyf.entry + 12, at)
    // Widths of the emptied letters, and the names that some fonts give to each of them.
    const hhea = tables.get('hhea')
    const hmtx = tables.get('hmtx')
    if (hhea && hmtx) {
      const full = v.getUint16(hhea.at + 34)
      for (let g = 0; g < full - 1; g++) if (!stay.has(g)) v.setUint32(hmtx.at + 4 * g, 0)
    }
    const post = tables.get('post')
    if (post && v.getUint32(post.at) === 0x00020000) {
      v.setUint32(post.at, 0x00030000)
      out.fill(0, post.at + 32, post.at + post.size)
      v.setUint32(post.entry + 12, 32)
    }
    return { bytes: out, emptied }
  } catch {
    return null
  }
}

/** Which outline a code of a simple font uses, by the tables of the font itself. */
export function cmapOf(font: Uint8Array): ((code: number, unicode: number) => number[]) | null {
  try {
    const v = new DataView(font.buffer, font.byteOffset, font.byteLength)
    let at = 0
    for (let i = 0; i < v.getUint16(4); i++) if (String.fromCharCode(...font.subarray(12 + 16 * i, 16 + 16 * i)) === 'cmap') at = v.getUint32(12 + 16 * i + 8)
    if (!at) return null
    const subs = Array.from({ length: v.getUint16(at + 2) }, (_, i) => at + v.getUint32(at + 4 + 8 * i + 4))
    const look = (s: number, c: number): number => {
      const format = v.getUint16(s)
      if (format === 0) return c < 256 ? font[s + 6 + c]! : 0
      if (format === 6) {
        const first = v.getUint16(s + 6)
        return c >= first && c < first + v.getUint16(s + 8) ? v.getUint16(s + 10 + 2 * (c - first)) : 0
      }
      if (format === 4) {
        const n = v.getUint16(s + 6)
        for (let i = 0; i < n; i += 2) {
          if (c > v.getUint16(s + 14 + i)) continue
          const start = v.getUint16(s + 16 + n + i)
          if (c < start) return 0
          const delta = v.getUint16(s + 16 + 2 * n + i)
          const pos = s + 16 + 3 * n + i
          const range = v.getUint16(pos)
          if (!range) return (c + delta) & 65535
          const g = v.getUint16(pos + range + 2 * (c - start))
          return g ? (g + delta) & 65535 : 0
        }
        return 0
      }
      if (format === 12) {
        for (let i = 0; i < v.getUint32(s + 12); i++) {
          const g = s + 16 + 12 * i
          if (c >= v.getUint32(g) && c <= v.getUint32(g + 4)) return v.getUint32(g + 8) + c - v.getUint32(g)
        }
        return 0
      }
      return -1
    }
    // A reader may take any of these ways, so all of them have to keep working.
    return (code, unicode) => subs.flatMap((s) => [code, 0xf000 + code, unicode].map((c) => look(s, c)))
  } catch {
    return null
  }
}
