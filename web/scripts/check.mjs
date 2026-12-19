// Goes through the whole work on a running site and reads the saved copy with the core: node scripts/check.mjs [url]

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PDFDocument, findPlaces, open, saves, traces } from '@underink/core'
import { chromium } from 'playwright'

const url = (process.argv[2] ?? 'http://localhost:5327').replace(/\/$/, '')
const browser = await chromium.launch()
const errors = []
const outside = new Set()
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
const p = await context.newPage()
p.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
p.on('pageerror', (e) => errors.push(String(e)))
p.on('request', (r) => !r.url().startsWith(url) && !/^(blob|data):/.test(r.url()) && outside.add(r.url()))

const make = p.getByRole('button', { name: 'Make the copy' })
const done = () => make.and(p.locator(':enabled')).waitFor({ timeout: 60000 })
const drawn = () => p.locator('.sheet[aria-busy=false]').waitFor()
const go = async (n) => {
  await p.getByRole('button', { name: new RegExp(`^Page ${n}`) }).click()
  await drawn()
}
const saved = async () => {
  await make.click()
  await p.getByRole('button', { name: /^Save/ }).waitFor({ timeout: 60000 })
  const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /^Save/ }).click()])
  const bytes = new Uint8Array(await readFile(await d.path()))
  return { bytes, name: d.suggestedFilename(), file: await open(bytes) }
}
const textOf = (f) => f.pages.map((x) => x.glyphs.map((g) => g.text).join('').replace(/\s/g, ''))

await p.goto(url)
await done()
assert.equal(await p.locator('section').first().locator('.row').count(), 11)

// The example as it comes: what was covered goes, what was only white stays and is reported.
const first = await saved()
let pages = textOf(first.file)
assert.ok(!/Solvang|Quist|broken|412/.test(pages[0]), 'covered words are gone')
assert.ok(/MaritSolvang/.test(pages[1]), 'unmarked words stay')
assert.ok(!/Solvang|1987|Quist/.test(pages[2]) && /gotmeoutofthecabin/.test(pages[2]), 'the layer behind the scan is cut and the rest of it stays')
assert.equal(saves(first.bytes).length, 0)
assert.deepEqual((await findPlaces(first.file)).map((x) => x.kind), [])
assert.match(first.name, /\(cut\)\.pdf$/)
assert.match(await p.locator('.rest').first().innerText(), /Marit Solvang page 2/, 'what cannot be seen comes first')
assert.match(await p.locator('.rest').nth(1).innerText(), /Idris Quist page 2/)
assert.match(await p.locator('.checks').innerText(), /Too short to be looked for there: [^\n]*412/)
await p.getByRole('button', { name: 'Save it with them in' }).waitFor()

// The report can mark what was left, and a drag and a box add the rest.
await p.getByRole('button', { name: 'Mark them there too' }).click()
await go(2)
const at = async (x, y) => {
  const b = await p.locator('.sheet').boundingBox()
  return [b.x + (x / 595) * b.width, b.y + ((842 - y) / 842) * b.height]
}
const drag = async (a, b) => {
  await p.mouse.move(...(await at(...a)))
  await p.mouse.down()
  await p.mouse.move(...(await at(...b)), { steps: 6 })
  await p.mouse.up()
}
await drag([90, 598], [110, 604])
await p.locator('.own').getByText('Foreman').waitFor()
await go(3)
await p.getByRole('button', { name: 'Box', exact: true }).click()
await drag([70, 400], [300, 440])
await p.locator('.own').getByText('An area').waitFor()
const second = await saved()
pages = textOf(second.file)
if (process.env.SHOW) console.log(pages)
assert.ok(!/Solvang|Quist|Renn|Aas|Foreman/.test(pages.join('')), 'names are gone everywhere')
assert.ok(!/Readoutandapproved/.test(pages[2]), 'the words under the box are gone')
assert.deepEqual(traces(second.file.doc, ['Solvang', 'Quist', 'Renn', 'Dahl', 'Henrike']), [])
const photo = second.file.pages[2].items.find((i) => i.kind === 'picture')
assert.ok(photo && second.bytes.length > 60000, 'the scan is still a picture')

assert.equal((await p.locator('.rest').innerText()).trim(), 'Foreman pages 1, 2', 'the same word in small letters is told')

// Undo and a search that finds nothing.
await p.getByRole('button', { name: 'Back to the marks' }).click()
await p.locator('.own').getByText('An area').waitFor()
await p.getByLabel('A name or number, on all pages').fill('Xerxes')
await p.getByRole('button', { name: 'Mark all' }).click()
await p.getByText(/is not in the text of this file/).waitFor()

// Half of a hidden name is searched: the whole of it is marked.
await p.getByRole('button', { name: 'Open a PDF' }).waitFor()
await p.reload()
await done()
await p.getByLabel('A name or number, on all pages').fill('Pelle')
await p.getByRole('button', { name: 'Mark all' }).click()
await p.getByText('1 place marked on page 2.').waitFor()
assert.equal(await p.getByRole('button', { name: 'Mark Pelle Aas, page 2' }).getAttribute('aria-pressed'), 'true')

// With the keys only: a word, then a box.
await go(2)
await p.getByRole('button', { name: 'Words', exact: true }).click()
await p.getByRole('application').focus()
for (let i = 0; i < 3; i++) await p.keyboard.press('ArrowRight')
await p.keyboard.press('ArrowDown')
await p.keyboard.press('Enter')
await p.locator('.heard').getByText(/, marked$/).waitFor({ state: 'attached' })
await p.getByRole('button', { name: 'Box', exact: true }).click()
await p.getByRole('application').focus()
for (const k of ['ArrowRight', 'ArrowDown', 'Shift+ArrowDown', 'Enter']) await p.keyboard.press(k)
await p.locator('.own').getByText('An area').waitFor()
assert.equal(await p.locator('.own .row').count(), 2)

// A file that cannot be opened leaves the one on the screen in working order.
await p.locator('input[type=file]').setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('no') })
await p.getByRole('alert').getByText(/broken.pdf could not be read/).waitFor()
const kept = await saved()
assert.ok(!/PelleAas/.test(textOf(kept.file)[1]))

// A locked file.
const doc = await PDFDocument.create()
doc.addPage([300, 200]).drawText('Locked away', { x: 40, y: 100, size: 14 })
doc.encrypt({ userPassword: 'fjord', ownerPassword: 'x' })
await p.locator('input[type=file]').setInputFiles({ name: 'locked.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
const pass = p.getByLabel(/Password/)
await pass.fill('wrong')
await p.getByRole('button', { name: 'Open', exact: true }).click()
await p.getByText(/does not open locked.pdf/).waitFor()
await pass.fill('fjord')
await p.getByRole('button', { name: 'Open', exact: true }).click()
await p.locator('.file').getByText('locked.pdf').waitFor()
await done()
await drawn()
await p.getByRole('button', { name: 'Words', exact: true }).click()
const b = await p.locator('.sheet').boundingBox()
await p.mouse.click(b.x + (50 / 300) * b.width, b.y + (95 / 200) * b.height)
await p.locator('.own').getByText('Locked').waitFor()
const third = await saved()
assert.equal(textOf(third.file)[0], 'away')

// Pages without text are named, and a copy without marks does not claim a cut.
const bare = await PDFDocument.create()
bare.addPage([300, 200]).drawRectangle({ x: 40, y: 40, width: 50, height: 50 })
await p.locator('input[type=file]').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await bare.save()) })
await p.locator('.file').getByText('scan.pdf').waitFor()
await p.getByText(/Page 1 holds no text/).waitFor()
assert.equal(await p.getByText('No hidden words were found').count(), 0)
await saved()
await p.getByRole('heading', { name: 'Nothing was cut' }).waitFor()
assert.ok(!/under the/.test(await p.locator('.checks').innerText()))

// Something that is no PDF.
await p.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') })
await p.getByRole('alert').getByText(/is not a PDF/).waitFor()

assert.deepEqual(errors, [])
assert.deepEqual([...outside], [], 'nothing is asked from other servers')
await browser.close()
console.log('check passed:', url)
