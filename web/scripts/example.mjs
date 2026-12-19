// Makes the example: an invented answer to a request for records, with the mistakes that real ones have.
//   node scripts/example.mjs

import { writeFileSync } from 'node:fs'
import { createCanvas } from '@napi-rs/canvas'
import { PDFDocument, PDFName, PDFString, StandardFonts, TextRenderingMode, popGraphicsState, pushGraphicsState, rgb, setTextRenderingMode } from '@cantoo/pdf-lib'

const A4 = [595, 842]
const ink = rgb(0.08, 0.08, 0.1)
const black = rgb(0, 0, 0)

const doc = await PDFDocument.create()
const serif = await doc.embedFont(StandardFonts.TimesRoman)
const bold = await doc.embedFont(StandardFonts.TimesRomanBold)
const sans = await doc.embedFont(StandardFonts.Helvetica)

/** Sets a paragraph to a width, both sides even, and gives back where each word stands. */
function paragraph(page, text, x, y, { width = 435, size = 11.5, lead = 17, font = serif } = {}) {
  const at = []
  let line = []
  const natural = (w) => w.reduce((s, t) => s + font.widthOfTextAtSize(t, size), 0)
  const space = font.widthOfTextAtSize(' ', size)
  const flush = (last) => {
    const gap = last ? space : (width - natural(line)) / (line.length - 1)
    let cx = x
    for (const w of line) {
      page.drawText(w, { x: cx, y, size, font, color: ink })
      const x1 = cx + font.widthOfTextAtSize(w, size)
      at.push({ w, x0: cx, x1, y })
      cx = x1 + gap
    }
    y -= lead
    line = []
  }
  for (const w of text.split(' ')) {
    if (natural([...line, w]) + space * line.length > width) flush(false)
    line.push(w)
  }
  flush(true)
  return { at, y }
}
/** A bar over words that follow each other, one for each line. */
function bar(page, at, first, count, nth = 0) {
  const starts = at.flatMap((p, i) => (p.w.startsWith(first) ? [i] : []))
  const words = at.slice(starts[nth], starts[nth] + count)
  for (const y of new Set(words.map((w) => w.y))) {
    const l = words.filter((w) => w.y === y)
    page.drawRectangle({ x: l[0].x0 - 1.5, y: y - 3, width: l.at(-1).x1 - l[0].x0 + 3, height: 13, color: black })
  }
}
function head(page, n) {
  page.drawText('Skarvik Harbour Authority', { x: 80, y: 770, size: 15, font: bold, color: ink })
  page.drawText('Records office, Quay 4, Skarvik', { x: 80, y: 754, size: 9.5, font: sans, color: ink })
  page.drawLine({ start: { x: 80, y: 744 }, end: { x: 515, y: 744 }, thickness: 0.7, color: ink })
  page.drawText(`Request 2026-118, page ${n} of 3`, { x: 80, y: 48, size: 9, font: sans, color: ink })
}

// Page 1: a letter.
const one = doc.addPage(A4)
head(one, 1)
one.drawText('Answer to your request for records on the crane accident', { x: 80, y: 704, size: 13.5, font: bold, color: ink })
const p1 = paragraph(one, 'You asked for the statements about the accident at berth 6 on 3 February 2026. We give you access to them, except for names and for matters of health, which are covered in the text below.', 80, 678)
const p2 = paragraph(one, 'The crane was driven by Marit Solvang, who had been on duty for eleven hours. The first person to reach the berth was Idris Quist from the pilot station. He saw that the load had slipped and that the left arm of the driver was broken in two places.', 80, p1.y - 8)
const p3 = paragraph(one, 'The foreman, Tobias Renn, had been told of the worn brake on 19 January. He says that he passed the message on to the head of maintenance and that no repair was ordered. The head of maintenance does not remember the call.', 80, p2.y - 8)
const p4 = paragraph(one, 'The authority has agreed with the driver on a payment of 412 000 crowns. Both sides have promised to keep the amount to themselves.', 80, p3.y - 8)
// A sentence that was taken out before the letter went. It is drawn by itself, so that the newer version can leave it away.
const key = one.node.newFontDictionary('Draft', serif.ref)
const taken = 'Internal: the repair was refused by Henrike Dahl to stay within the budget.'
one.node.addContentStream(doc.context.register(doc.context.stream(`BT ${key} 11.5 Tf 0.08 0.08 0.1 rg 80 ${p4.y + 4} Td (${taken}) Tj ET`)))
one.drawText('Records office', { x: 80, y: p4.y - 24, size: 11.5, font: serif, color: ink })

// Page 2: a table, where the names of two people were made white, and a name that everybody forgot.
const two = doc.addPage(A4)
head(two, 2)
two.drawText('Hours on duty, 1 to 3 February', { x: 80, y: 704, size: 13.5, font: bold, color: ink })
const rows = [
  ['Post', 'Name', '1 Feb', '2 Feb', '3 Feb'],
  ['Crane 2', 'Marit Solvang', '9.0', '12.5', '11.0'],
  ['Crane 4', 'Pelle Aas', '8.0', '8.0', '7.5'],
  ['Foreman', 'Tobias Renn', '10.0', '9.5', '9.0'],
  ['Pilot station', 'Idris Quist', '8.0', '8.0', '8.0'],
]
const columns = [86, 190, 340, 400, 460]
rows.forEach((r, i) => {
  const y = 672 - i * 24
  r.forEach((t, k) => two.drawText(t, { x: columns[k], y, size: 11, font: i ? sans : bold, color: k === 1 && i > 0 && i < 4 ? rgb(1, 1, 1) : ink }))
  two.drawLine({ start: { x: 80, y: y - 8 }, end: { x: 515, y: y - 8 }, thickness: i ? 0.4 : 0.9, color: ink })
})
paragraph(two, 'The hours are taken from the gate log. The foreman has signed them. The entry of 2 February was corrected by hand after Solvang had pointed out that her break was missing.', 80, 520)

// The version that was saved first has the sum in it, and the names without bars.
doc.setTitle('Answer to request 2026-118 (accident of M. Solvang)')
doc.setAuthor('Henrike Dahl')
doc.setCreator('')
doc.setProducer('')
const first = await doc.save({ useObjectStreams: false })

const late = await PDFDocument.load(first, { updateMetadata: false, forIncrementalUpdate: true })
const snap = late.takeSnapshot()
const page = late.getPage(0)
snap.markRefForSave(page.ref)
const contents = page.node.Contents()
const draft = contents.asArray().findIndex((r) => Buffer.from(late.context.lookup(r).getContents()).includes('Internal:'))
contents.remove(draft)
// The bars are drawn on top, as a word processor or a drawing tool does it.
bar(page, p2.at, 'Marit', 2)
bar(page, p2.at, 'Idris', 2)
bar(page, p2.at, 'left', 11)
bar(page, p3.at, 'Tobias', 2)
// The sum was taken out with more care, but the file still has the version from before.
const white = p4.at.filter((w) => ['412', '000'].includes(w.w))
page.drawRectangle({ x: white[0].x0 - 1.5, y: white[0].y - 3, width: white[1].x1 - white[0].x0 + 3, height: 13, color: black })
const { context } = late
const note = context.register(
  context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [525, 560, 545, 580], Contents: PDFString.of('Henrike: is Renn fine with this? His lawyer called twice.'), T: PDFString.of('H. Dahl'), Name: 'Comment', F: 4 }),
)
page.node.set(PDFName.of('Annots'), context.obj([note]))

// Page 3: a scan. The picture has its bars, but the text that was read from it before has not.
const three = late.addPage(A4)
const [w, h] = [1240, 1754]
const canvas = createCanvas(w, h)
const g = canvas.getContext('2d')
g.fillStyle = '#f4f2ec'
g.fillRect(0, 0, w, h)
g.translate(8, -6)
g.rotate(0.004)
g.fillStyle = '#23222a'
const s = w / 595
const typed = [
  ['STATEMENT', 150],
  ['given at the hospital in Skarvik on 5 February 2026', 178],
  ['Name:    Marit Solvang', 222],
  ['Born:    14 August 1987', 244],
  ['I had asked for relief at two o\u2019clock. Nobody came.', 288],
  ['When I lowered the load the brake did not hold. I heard', 310],
  ['it slide, and I put my arm out, which was stupid.', 332],
  ['Idris Quist got me out of the cabin. He held my hand', 354],
  ['until the ambulance was there.', 376],
  ['Read out and approved.', 420],
]
const courier = await late.embedFont(StandardFonts.Courier)
g.font = `${11.5 * s}px "Courier Prime", "Liberation Mono", "DejaVu Sans Mono", monospace`
const unit = courier.widthOfTextAtSize('0', 11.5)
for (const [t, y] of typed) [...t].forEach((c, i) => g.fillText(c, (80 + i * unit) * s, y * s))
const cover = (line, text) => {
  const [t, y] = typed[line]
  g.fillStyle = '#0a0a0c'
  g.fillRect((80 + t.indexOf(text) * unit - 2) * s, (y - 10.5) * s, (text.length * unit + 4) * s, 15 * s)
}
cover(2, 'Marit Solvang')
cover(3, '14 August 1987')
cover(7, 'Idris Quist')
let seed = 11
const px = g.getImageData(0, 0, w, h)
for (let i = 0; i < px.data.length; i += 4) {
  seed = (seed * 48271) % 2147483647
  const d = (seed % 17) - 8
  for (let k = 0; k < 3; k++) px.data[i + k] = Math.max(0, Math.min(255, px.data[i + k] + d))
}
g.putImageData(px, 0, 0)
const image = await late.embedJpg(canvas.toBuffer('image/jpeg', 72))
three.drawImage(image, { x: 0, y: 0, width: A4[0], height: A4[1] })
three.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible))
for (const [t, y] of typed) three.drawText(t.replaceAll('\u2019', "'"), { x: 80, y: 842 - y, size: 11.5, font: courier })
three.pushOperators(popGraphicsState())

for (const ref of [late.catalog.get(PDFName.of('Pages')), three.ref]) snap.markRefForSave(ref)
const more = await late.saveIncremental(snap)
const bytes = Buffer.concat([first, Buffer.from(more)])
writeFileSync(new URL('../public/example.pdf', import.meta.url), bytes)
console.log(`example.pdf: ${bytes.length} bytes`)
