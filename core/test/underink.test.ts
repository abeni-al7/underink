import { deflateSync } from 'node:zlib'
import { readFile } from 'node:fs/promises'
import { PDFDict, PDFDocument, PDFRawStream, degrees, rgb, PDFName } from '@cantoo/pdf-lib'
import { describe, expect, test } from 'vitest'
import { bytesOf, contentOf, get } from '../src/pdf.ts'
import { NeedsPassword, findPlaces, findingsOf, open, redact, saves, search, shadesOf, traces, whereStill, type Box } from '../src/index.ts'
import { readOps, write } from '../src/tokens.ts'
import { black, how, line, note, save, sheet, str } from './make.ts'
import { look, textOf } from './reader.ts'

const findAll = async (bytes: Uint8Array) => {
  const o = await open(bytes)
  return (await Promise.all(o.pages.map(async (p, i) => findingsOf(p, i, await look(bytes, i))))).flat()
}
const marks = async (bytes: Uint8Array, ...words: string[]) => {
  const o = await open(bytes)
  const out = new Map<number, Box[]>()
  for (const w of words) for (const h of search(o.pages, w)) out.set(h.page, [...(out.get(h.page) ?? []), ...h.boxes])
  return out
}
const drawing = async (bytes: Uint8Array, page = 0) => {
  const doc = await PDFDocument.load(bytes)
  const p = doc.getPage(page)
  return new TextDecoder('latin1').decode(contentOf(doc.context, p.node.Contents()).bytes)
}

describe('commands', () => {
  test('come back as they were written', () => {
    const text = '[(a\\(b\\)\\101) -12.5 <4142>] TJ /F#31 12 Tf << /A [1 2] /B (x) >> BDC q Q'
    const ops = readOps(new TextEncoder().encode(text))
    expect(ops.map((o) => o.op)).toEqual(['TJ', 'Tf', 'BDC', 'q', 'Q'])
    expect(write(ops[0]!.args[0]!)).toBe('[<612862294131> -12.5 <4142>]'.replace('612862294131', '612862' + '2941'))
    expect(write(ops[1]!.args[0]!)).toBe('/F1')
  })
  test('an inline picture with EI inside of its data does not end early', () => {
    const ops = readOps(new TextEncoder().encode('BI /W 2 /H 2 ID aEIb\u0001 EI\u0002zz EI Q'))
    expect(ops.map((o) => o.op)).toEqual(['BI', 'Q'])
  })
})

describe('finding', () => {
  test('words under a bar, and only those', async () => {
    const s = await sheet()
    const words = line(s, 'The claim was made by Marta Lindqvist on Monday', 40, 200)
    const [a, b] = [words[5]!, words[6]!]
    s.page.drawRectangle({ x: a.x0 - 1, y: a.y0, width: b.x1 - a.x0 + 2, height: 14, color: black })
    const [f, ...rest] = await findAll(await save(s.doc))
    expect(rest).toEqual([])
    expect(f).toMatchObject({ why: 'covered', text: 'Marta Lindqvist', page: 0 })
  })
  test('white words on a white page, and words past the edge', async () => {
    const s = await sheet()
    s.page.drawText('ignore this candidate', { x: 40, y: 100, size: 10, font: s.font, color: rgb(1, 1, 1) })
    s.page.drawText('beyond', { x: 40, y: 340, size: 10, font: s.font })
    expect((await findAll(await save(s.doc))).map((f) => [f.why, f.text])).toEqual([['same colour', 'ignore this candidate'], ['outside', 'beyond']])
  })
  test('words on a layer that is switched off', async () => {
    const s = await sheet()
    s.page.drawText('shown', { x: 40, y: 200, size: 12, font: s.font })
    const { context } = s.doc
    const layer = context.register(context.obj({ Type: 'OCG', Name: str('Draft') }))
    s.doc.catalog.set(PDFName.of('OCProperties'), context.obj({ OCGs: [layer], D: { OFF: [layer] } }))
    s.page.node.Resources()!.set(PDFName.of('Properties'), context.obj({ L1: layer }))
    s.page.node.addContentStream(context.register(context.stream('/OC /L1 BDC')))
    s.page.resetPosition()
    const key = s.page.node.newFontDictionary('Extra', s.font.ref)
    s.page.node.addContentStream(context.register(context.stream(`BT ${key} 12 Tf 40 150 Td (held back) Tj ET EMC`)))
    const bytes = await save(s.doc)
    expect((await findAll(bytes)).map((f) => [f.why, f.text])).toEqual([['not shown', 'held back']])
    expect((await findPlaces(await open(bytes))).map((p) => [p.kind, p.name])).toEqual([['layer', 'Draft']])
  })
  test('a bar that is a note, which any reader can push aside', async () => {
    const s = await sheet()
    const w = line(s, 'Account 4471 0082 belongs to him', 40, 200)
    const { context } = s.doc
    const form = context.register(context.stream('0 g 0 0 100 20 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 20] }))
    note(s, { Subtype: 'Square', Rect: [w[1]!.x0 - 1, 195, w[2]!.x1 + 1, 212], F: 4, AP: { N: form } })
    expect(await findAll(await save(s.doc))).toMatchObject([{ why: 'note', text: '4471 0082' }])
  })
  test('nothing on a page where white letters stand on a dark box', async () => {
    const s = await sheet()
    s.page.drawRectangle({ x: 30, y: 190, width: 200, height: 24, color: black })
    s.page.drawText('Annual report', { x: 40, y: 198, size: 12, font: s.font, color: rgb(1, 1, 1) })
    s.page.drawRectangle({ x: 30, y: 100, width: 200, height: 24, borderColor: black, borderWidth: 1 })
    s.page.drawText('in a frame', { x: 40, y: 108, size: 12, font: s.font })
    expect(await findAll(await save(s.doc))).toEqual([])
  })
})

describe('cutting', () => {
  const letter = async (name: string, justify?: number) => {
    const s = await sheet()
    line(s, 'In the matter of the estate', 40, 230)
    line(s, `Payment to ${name} was approved by the board`, 40, 200, 12, justify)
    line(s, 'and recorded on the same day.', 40, 180)
    return save(s.doc)
  }

  test('the words are gone for another reader, and everything else is still text', async () => {
    const bytes = await letter('Marta Lindqvist')
    const r = await redact(bytes, await marks(bytes, 'Marta Lindqvist'), how(bytes))
    const [text] = await textOf(r.bytes)
    expect(text).not.toMatch(/Marta|Lindq/)
    expect(text!.replace(/\s+/g, ' ')).toMatch(/In the matter of the estate ?Payment to ?was approved by the board ?and recorded on the same day\./)
    expect(r.words).toEqual(['Marta', 'Lindqvist'])
    expect(r.pages[0]!.bars).toHaveLength(1)
    expect(traces((await open(r.bytes)).doc, r.words)).toEqual([])
  })

  test.each([undefined, 345])('two letters that differ only in the name come out the same, byte for byte (justified: %s)', async (justify) => {
    const out = await Promise.all(
      ['Marta Lindqvist', 'Bo Ek', 'Wilhelmina M. Oomkens'].map(async (name) => {
        const bytes = await letter(name, justify)
        return (await redact(bytes, await marks(bytes, name), how(bytes))).bytes
      }),
    )
    expect(Buffer.compare(out[0]!, out[1]!)).toBe(0)
    expect(Buffer.compare(out[0]!, out[2]!)).toBe(0)
  })

  test('left in place, the other words do not move', async () => {
    const bytes = await letter('Marta Lindqvist')
    const at = async (b: Uint8Array) => (await open(b)).pages[0]!.glyphs.filter((g) => g.text === 'b').map((g) => [Math.round(g.x * 10), Math.round(g.y * 10)])
    const r = await redact(bytes, await marks(bytes, 'Marta Lindqvist'), how(bytes, { close: false }))
    expect(await at(r.bytes)).toEqual((await at(bytes)))
    expect((await textOf(r.bytes))[0]).not.toContain('Marta')
  })

  test('the old bar goes, so that the new one can have its own width', async () => {
    const s = await sheet()
    const w = line(s, 'Signed by Marta Lindqvist in Lund', 40, 200)
    s.page.drawRectangle({ x: w[2]!.x0 - 1, y: 196, width: w[3]!.x1 - w[2]!.x0 + 2, height: 15, color: black })
    const bytes = await save(s.doc)
    const found = await findAll(bytes)
    const r = await redact(bytes, new Map([[0, found.map((f) => f.region)]]), how(bytes))
    const o = await open(r.bytes)
    const fills = o.pages[0]!.items.filter((i) => i.kind === 'fill')
    expect(fills).toHaveLength(1)
    expect(fills[0]!.box.x1 - fills[0]!.box.x0).toBeCloseTo(2.4 * 12, 1)
    expect(await findAll(r.bytes)).toEqual([])
  })

  test('columns of a table stay where they are', async () => {
    const s = await sheet()
    s.page.drawText('Salary', { x: 40, y: 200, size: 11, font: s.font })
    s.page.drawText('48 200', { x: 180, y: 200, size: 11, font: s.font })
    s.page.drawText('March', { x: 300, y: 200, size: 11, font: s.font })
    const bytes = await save(s.doc)
    const r = await redact(bytes, await marks(bytes, '48 200'), how(bytes))
    const x = (await open(r.bytes)).pages[0]!.glyphs.find((g) => g.text === 'M')!.x
    expect(x).toBeCloseTo(300, 2)
  })

  test('two columns in one string: the other one does not move', async () => {
    const s = await sheet()
    const f = s.page.node
    s.page.drawText('x', { x: 1, y: 1, size: 1, font: s.font })
    const name = f.Resources()!.lookup(PDFName.of('Font'), PDFDict).keys()[0]!
    s.page.node.addContentStream(s.doc.context.register(s.doc.context.stream(`BT ${name} 12 Tf 40 200 Td [(Name Olga) -9000 (Town Visby)] TJ 0 -20 Td (below) Tj ET`)))
    const bytes = await save(s.doc)
    const before = (await open(bytes)).pages[0]!.glyphs
    const r = await redact(bytes, await marks(bytes, 'Olga'), how(bytes))
    const after = (await open(r.bytes)).pages[0]!.glyphs
    for (const c of ['T', 'b', 'w']) expect(after.findLast((g) => g.text === c)!.x).toBeCloseTo(before.findLast((g) => g.text === c)!.x, 1)
    expect((await textOf(r.bytes))[0]).not.toContain('Olga')
  })

  test('two columns in one string, each with a cut word: the rest of both stays', async () => {
    const s = await sheet()
    s.page.drawText('x', { x: 1, y: 1, size: 1, font: s.font })
    const name = s.page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict).keys()[0]!
    s.page.node.addContentStream(s.doc.context.register(s.doc.context.stream(`BT ${name} 12 Tf 40 200 Td [(Paid to Nora Lind today) -4000 (Rest for Emil Krantz later) -4000 (Third)] TJ ET`)))
    const bytes = await save(s.doc)
    const r = await redact(bytes, await marks(bytes, 'Lind', 'Krantz'), how(bytes))
    expect((await textOf(r.bytes))[0]!.match(/Third/g)).toHaveLength(1)
    const left = (await textOf(r.bytes))[0]!.replace(/\s+/g, ' ')
    for (const part of ['Paid to Nora', 'today', 'Rest for Emil', 'later']) expect(left).toContain(part)
    // Commands that run into each other would be none that a PDF knows.
    for (const o of readOps(new TextEncoder().encode(await drawing(r.bytes)))) expect(o.op).not.toMatch(/[a-zA-Z][2-9]|[a-zA-Z]0$/)
  })

  test('a letterhead that several pages share is only changed on the page that was marked', async () => {
    const s = await sheet()
    const inner = await sheet([200, 40])
    inner.page.drawText('Office of Ingrid Sol', { x: 5, y: 10, size: 12, font: inner.font })
    const [form] = await s.doc.embedPdf(await save(inner.doc))
    s.page.drawPage(form!, { x: 40, y: 220 })
    s.doc.addPage([420, 300]).drawPage(form!, { x: 40, y: 220 })
    const bytes = await save(s.doc)
    const all = await marks(bytes, 'Ingrid')
    const r = await redact(bytes, new Map([[0, all.get(0)!]]), how(bytes))
    const [one, two] = await textOf(r.bytes)
    expect(one).not.toContain('Ingrid')
    expect(one).toContain('Office of')
    expect(two).toContain('Ingrid')
    expect(whereStill((await open(r.bytes)).pages, r.words, [])).toEqual([{ word: 'Ingrid', pages: [1] }])
  })

  test('a name that stands elsewhere is told as a whole, and its part where it stands alone', async () => {
    const s = await sheet()
    line(s, 'Seen by Olga Hult. Later (Hult) left, Schult not.', 40, 200)
    const o = await open(await save(s.doc))
    expect(whereStill(o.pages, ['Olga', 'Hult'], ['Olga Hult,'])).toEqual([{ word: 'Olga Hult', pages: [0] }, { word: 'Hult', pages: [0] }])
    expect(whereStill(o.pages, ['Olga'], ['Olga Hult'])).toEqual([{ word: 'Olga Hult', pages: [0] }])
  })

  test('pixels of a picture are painted over in the picture itself, and in its mask', async () => {
    const s = await sheet()
    const [w, h] = [100, 50]
    const px = new Uint8Array(w * h * 3).map((_, i) => (i * 37) % 200 + 40)
    const { context } = s.doc
    const raw = (data: Uint8Array, d: Record<string, unknown>) => {
      const z = new Uint8Array(deflateSync(data))
      return context.register(PDFRawStream.of(context.obj({ Type: 'XObject', Subtype: 'Image', Width: w, Height: h, BitsPerComponent: 8, Filter: 'FlateDecode', Length: z.length, ...d } as never) as never, z))
    }
    const mask = raw(new Uint8Array(w * h).map((_, i) => i % 251), { ColorSpace: 'DeviceGray' })
    const image = raw(px, { ColorSpace: 'DeviceRGB', SMask: mask })
    s.page.node.setXObject(PDFName.of('Im'), image)
    s.page.node.addContentStream(context.register(context.stream('q 200 0 0 100 100 100 cm /Im Do Q')))
    const bytes = await save(s.doc)
    const r = await redact(bytes, new Map([[0, [{ x0: 140, x1: 180, y0: 130, y1: 160 }]]]), how(bytes))
    expect(r.pages[0]).toMatchObject({ pictured: [], pictures: 1 })
    const picture = (await open(r.bytes)).pages[0]!.items.find((i) => i.kind === 'picture')!
    const now = bytesOf(picture.stream)!
    const soft = bytesOf(get(picture.stream!.dict, 'SMask'))!
    // Half a unit of the page for each pixel: 20 to 40 across, and 20 to 35 down from the top.
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const inside = x >= 20 && x < 40 && y >= 20 && y < 35
        const i = y * w + x
        expect([now[3 * i], soft[i]]).toEqual(inside ? [0, 255] : [px[3 * i], i % 251])
      }
  })

  test('a page that cannot be cut becomes a picture without the words', async () => {
    const s = await sheet()
    line(s, 'A secret drawing', 40, 200)
    // A shape that runs out from under the region.
    s.page.drawSvgPath('M 0 0 C 40 60 80 -60 160 0 L 120 90 Z', { x: 60, y: 215, color: rgb(0.7, 0.7, 0.9) })
    const bytes = await save(s.doc)
    const region = { x0: 45, x1: 130, y0: 150, y1: 215 }
    const r = await redact(bytes, new Map([[0, [region]]]), how(bytes))
    expect(r.pages[0]!.pictured).not.toEqual([])
    expect((await textOf(r.bytes))[0]!.trim()).toBe('')
    const now = (await open(r.bytes)).pages[0]!
    expect(shadesOf(await look(r.bytes), now, { x0: 50, x1: 125, y0: 155, y1: 210 })!.bright).toBeLessThan(3)
  })

  test('turned pages and turned words', async () => {
    const s = await sheet()
    s.page.setRotation(degrees(90))
    s.page.drawText('sideways Kerstin here', { x: 100, y: 60, size: 12, font: s.font, rotate: degrees(90) })
    const bytes = await save(s.doc)
    const r = await redact(bytes, await marks(bytes, 'Kerstin'), how(bytes))
    const [text] = await textOf(r.bytes)
    expect(text).not.toContain('Kerstin')
    expect(text).toMatch(/sideways ?here/)
  })
})

describe('the rest of the file', () => {
  test('an older version is found, read, and not carried along', async () => {
    const s = await sheet()
    line(s, 'Offer from Nordvik for 61400 crowns', 40, 200)
    const first = await save(s.doc)
    const doc = await PDFDocument.load(first)
    const page = doc.getPage(0)
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream('q Q')))
    // Saved the way many programs do it: the changes are put behind the old file.
    const ref = page.ref
    const body = `\n${ref.objectNumber} 0 obj\n<</Type/Page/Parent ${(page.node.get(PDFName.of('Parent')) as { toString(): string }).toString()}/MediaBox[0 0 420 300]/Resources<<>>>>\nendobj\n`
    const old = Number(/startxref\s+(\d+)/.exec(new TextDecoder('latin1').decode(first))![1])
    const at = first.length + 1
    const xref = first.length + body.length
    const root = /\/Root (\d+ 0 R)/.exec(new TextDecoder('latin1').decode(first))![1]
    const tail = `xref\n${ref.objectNumber} 1\n${String(at).padStart(10, '0')} 00000 n \ntrailer\n<</Size 99/Root ${root}/Prev ${old}>>\nstartxref\n${xref}\n%%EOF\n`
    const bytes = new Uint8Array(Buffer.concat([first, Buffer.from(body + tail)]))
    expect(saves(bytes)).toHaveLength(1)
    expect((await textOf(bytes))[0]).not.toContain('Nordvik')
    const places = await findPlaces(await open(bytes))
    expect(places).toMatchObject([{ kind: 'revision', name: 'version 1 of 2', text: 'Offer from Nordvik for 61400 crowns' }])
    const r = await redact(bytes, new Map(), how(bytes))
    expect(saves(r.bytes)).toEqual([])
    expect(traces((await open(r.bytes)).doc, ['Nordvik'])).toEqual([])
  })

  test('notes, links, titles, bookmarks and attachments that repeat a cut word', async () => {
    const s = await sheet()
    line(s, 'Witness: Agneta Holm, born 1961', 40, 200)
    line(s, 'Ask Agneta, then file', 40, 170)
    s.doc.setTitle('Statement of Agneta Holm')
    s.doc.setAuthor('K. Berg')
    note(s, { Subtype: 'Text', Rect: [300, 20, 320, 40], Contents: str('check Agneta again'), T: str('KB') })
    note(s, { Subtype: 'Text', Rect: [340, 20, 360, 40], Contents: str('looks fine'), T: str('KB') })
    note(s, { Subtype: 'Link', Rect: [40, 20, 80, 40], A: { S: 'URI', URI: str('mailto:agneta%20holm@example.org') } })
    await s.doc.attach(new TextEncoder().encode('Agneta Holm'), 'statement.txt')
    const bytes = await save(s.doc)
    const kinds = (await findPlaces(await open(bytes))).map((p) => p.kind)
    expect(kinds).toEqual(['note', 'note', 'title', 'title', 'attachment'])
    const r = await redact(bytes, await marks(bytes, 'Agneta Holm,', 'Agneta,'), how(bytes))
    const after = await open(r.bytes)
    expect((await findPlaces(after)).map((p) => [p.kind, p.text])).toEqual([['note', 'looks fine']])
    for (const w of ['Agneta', 'agneta', 'Berg']) expect(traces(after.doc, [w])).toEqual([])
  })

  test('a cut word in the name of a layer, in a place to jump to, and in the second reading of another page', async () => {
    const s = await sheet()
    line(s, 'Witness: Agneta Holm', 40, 200)
    const two = s.doc.addPage([420, 300])
    const { context, catalog } = s.doc
    const layer = context.register(context.obj({ Type: 'OCG', Name: str('Agneta draft') }))
    catalog.set(PDFName.of('OCProperties'), context.obj({ OCGs: [layer], D: {} }))
    catalog.set(PDFName.of('Names'), context.obj({ Dests: { Names: [str('holm-agneta'), [two.ref, 'Fit']] } }))
    two.node.addContentStream(context.register(context.stream('/Span <</ActualText (said Agneta) /MCID 3>> BDC 0 0 5 5 re f EMC')))
    const bytes = await save(s.doc)
    expect(traces((await open(bytes)).doc, ['Agneta'])).toEqual(['Agneta'])
    const r = await redact(bytes, await marks(bytes, 'Agneta'), how(bytes))
    expect(traces((await open(r.bytes)).doc, ['Agneta', 'agneta'])).toEqual([])
    expect(await drawing(r.bytes, 1)).toMatch(/\/MCID 3>> BDC/)
  })

  test('a drawing that contains itself many times comes to an end', async () => {
    const s = await sheet()
    const { context } = s.doc
    const self = context.nextRef()
    context.assign(self, context.stream('/X Do '.repeat(30), { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9], Resources: { XObject: { X: self } } }))
    s.page.node.setXObject(PDFName.of('X'), self)
    s.page.node.addContentStream(context.register(context.stream('/X Do')))
    const o = await open(await save(s.doc))
    expect([...o.pages[0]!.strange].length).toBeGreaterThan(0)
  })

  test('what is written in a form field goes with its field', async () => {
    const s = await sheet()
    const field = s.doc.getForm().createTextField('person.number')
    field.setText('610412-5523')
    field.addToPage(s.page, { x: 40, y: 100, width: 140, height: 20 })
    const bytes = await save(s.doc)
    expect(await findPlaces(await open(bytes))).toMatchObject([{ kind: 'field', name: 'person.number', text: '610412-5523' }])
    const r = await redact(bytes, new Map([[0, [{ x0: 38, x1: 190, y0: 95, y1: 125 }]]]), how(bytes))
    const after = await open(r.bytes)
    expect(await findPlaces(after)).toEqual([])
    expect(traces(after.doc, ['610412'])).toEqual([])
    expect(Buffer.from(r.bytes).includes('610412')).toBe(false)
  })

  test('the drawing of the new page does not tell where the old words ended', async () => {
    const s = await sheet()
    const w = line(s, 'from Marta Lindqvist until now', 40, 200)
    const bytes = await save(s.doc)
    const r = await redact(bytes, await marks(bytes, 'Marta Lindqvist'), how(bytes))
    const text = await drawing(r.bytes)
    for (const k of [1, 2, 3, 4]) expect(text).not.toContain(String(Math.round(w[k]!.x0 * 100) / 100))
  })
})

describe.each(['chrome', 'office'])('a letter written by %s', (program) => {
  const file = async () => new Uint8Array(await readFile(new URL(`./files/${program}.pdf`, import.meta.url)))

  test('loses the name in all five places, and keeps the rest', async () => {
    const bytes = await file()
    const r = await redact(bytes, await marks(bytes, 'Marta Lindqvist'), how(bytes))
    expect(r.pages[0]).toMatchObject({ pictured: [], kept: 0 })
    const squeeze = (s: string) => s.replace(/[\s\u00ad]/g, '')
    const [before, after] = [await textOf(bytes), await textOf(r.bytes)].map((t) => squeeze(t.join('')))
    expect(after).toBe(before!.replaceAll('MartaLindqvist', ''))
    expect(await findAll(r.bytes)).toEqual([])
  })

  test('its font forgets a letter that only the name had', async () => {
    const bytes = await file()
    // The only M outside of the name stands in "March".
    const all = new Map([...(await marks(bytes, 'Marta Lindqvist', 'March'))])
    const r = await redact(bytes, all, how(bytes))
    expect(r.letters).toEqual([])
    const shapes = async (b: Uint8Array) => {
      const { doc } = await open(b)
      let full = 0
      for (const [, o] of doc.context.enumerateIndirectObjects()) {
        const d = o instanceof PDFDict ? o : undefined
        const program = get(d, 'FontFile2')
        const font = program && bytesOf(program)
        if (!font) continue
        const v = new DataView(font.buffer, font.byteOffset, font.byteLength)
        const table = (name: string) => {
          for (let i = 0; i < v.getUint16(4); i++) if (String.fromCharCode(...font.subarray(12 + 16 * i, 16 + 16 * i)) === name) return v.getUint32(20 + 16 * i)
          return 0
        }
        const long = v.getInt16(table('head') + 50) === 1
        const at = (g: number) => (long ? v.getUint32(table('loca') + 4 * g) : 2 * v.getUint16(table('loca') + 2 * g))
        for (let g = 0; g < v.getUint16(table('maxp') + 4); g++) if (at(g + 1) > at(g)) full++
      }
      return full
    }
    expect(await shapes(r.bytes)).toBeLessThan(await shapes(bytes))
  })
})

test('a locked file asks for its password, and the copy has no lock', async () => {
  const s = await sheet()
  line(s, 'For Marta Lindqvist only', 40, 200)
  s.doc.encrypt({ userPassword: 'fjord', ownerPassword: 'owner' })
  const bytes = await save(s.doc)
  await expect(open(bytes)).rejects.toThrow(NeedsPassword)
  const o = await open(bytes, 'fjord')
  const r = await redact(bytes, new Map([[0, search(o.pages, 'Marta Lindqvist')[0]!.boxes]]), how(bytes), 'fjord')
  expect((await textOf(r.bytes))[0]!.replace(/\s+/g, ' ')).toMatch(/For ?only/)
})
