// Takes the review captures from a running site: node scripts/capture.mjs [url]

import { mkdirSync } from 'node:fs'
import { PDFDocument } from '@cantoo/pdf-lib'
import { chromium } from 'playwright'

const url = (process.argv[2] ?? 'http://localhost:5327').replace(/\/$/, '')
const dir = new URL('../.impeccable/review/', import.meta.url).pathname
mkdirSync(dir, { recursive: true })
const errors = []
const overflow = {}
const browser = await chromium.launch()

async function page(width, height, touch = false, wait = true) {
  const c = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: touch })
  const p = await c.newPage()
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  p.on('pageerror', (e) => errors.push(String(e)))
  await p.goto(url)
  if (wait) {
    await p.getByRole('button', { name: 'Make the copy' }).and(p.locator(':enabled')).waitFor({ timeout: 60000 })
    await p.locator('.sheet[aria-busy=false]').waitFor()
  }
  return p
}
const shot = (p, name, fullPage = false) => p.screenshot({ path: `${dir}${name}.png`, fullPage })
const measure = async (p, name) => (overflow[name] = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth))
const ready = (p) => p.locator('.sheet[aria-busy=false]').waitFor()

const d = await page(1440, 900)
await shot(d, 'desktop')
await d.getByRole('button', { name: 'Hold to the light' }).click()
await shot(d, 'desktop-no-light')
await d.getByRole('button', { name: 'Hold to the light' }).click()
await d.getByRole('button', { name: /^Page 2/ }).click()
await ready(d)
await shot(d, 'desktop-page2')
await d.getByLabel('A name or number, on all pages').fill('Solvang')
await d.getByRole('button', { name: 'Mark all' }).click()
await d.getByText(/places? marked on/).waitFor()
await shot(d, 'desktop-search')
const s = await d.locator('.sheet').boundingBox()
await d.mouse.move(s.x + s.width * 0.2, s.y + s.height * 0.375)
await d.mouse.down()
await d.mouse.move(s.x + s.width * 0.55, s.y + s.height * 0.383, { steps: 5 })
await shot(d, 'desktop-drag')
await d.mouse.up()
await d.keyboard.press('Control+z')
await d.locator('.lists').evaluate((e) => (e.scrollTop = e.scrollHeight))
await shot(d, 'desktop-panel-end')
await d.getByRole('button', { name: 'Make the copy' }).click()
await d.getByRole('button', { name: /^Save/ }).waitFor({ timeout: 60000 })
await ready(d)
await shot(d, 'desktop-report')
console.log((await d.locator('.checks > li').allInnerTexts()).join('\n'))
await d.locator('.checks').evaluate((e) => (e.closest('.lists').scrollTop = 9999))
await shot(d, 'desktop-report-end')
await d.getByRole('button', { name: /^Page 1/ }).click()
await ready(d)
await d.waitForTimeout(300)
await shot(d, 'desktop-copy1')
await d.getByRole('button', { name: /^Page 3/ }).click()
await ready(d)
await d.waitForTimeout(300)
await shot(d, 'desktop-copy3')
await measure(d, '1440')

const bad = await page(1440, 900)
await bad.locator('input[type=file]').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('this is no pdf') })
await bad.getByRole('alert').waitFor()
await shot(bad, 'desktop-fault')

const none = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const n = await none.newPage()
await n.route('**/example.pdf', (r) => r.abort())
await n.goto(url)
await n.getByRole('alert').waitFor()
await shot(n, 'desktop-empty')

await d.getByRole('button', { name: 'Copy', exact: true }).waitFor()
await d.locator('.checks > li').first().evaluate((li) => {
  li.className = 'fault'
  li.querySelector('p').textContent = 'Under the bars a second reader still finds: \u201cSolvang\u201d on page 2.'
})
await d.locator('.lists').evaluate((e) => (e.scrollTop = 0))
await shot(d, 'desktop-not-passed')
await n.unroute('**/example.pdf')
let free
await n.route('**/example.pdf', async (r) => (await new Promise((go) => (free = go)), r.continue()))
await n.goto(url)
await n.getByText('Opening the file').waitFor()
await shot(n, 'desktop-opening')
free()

// A long file with much in it.
const doc = await PDFDocument.create()
for (let i = 0; i < 60; i++) {
  const q = doc.addPage([595, 842])
  q.drawText(`Protocol ${i + 1}`, { x: 70, y: 760, size: 18 })
  for (let k = 0; k < 24; k++) q.drawText(`Line ${k + 1}: the witness Nils Abrahamsen was heard about the matter of the boat`, { x: 70, y: 720 - k * 22, size: 11 })
  if (i % 3 === 0) for (const k of [2, 9]) q.drawRectangle({ x: 152, y: 717 - k * 22, width: 94, height: 13 })
}
await bad.locator('input[type=file]').setInputFiles({ name: 'Protocols of the harbour inquiry, final version for release (2).pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
await bad.getByText(/Holding page [2-9]/).waitFor({ timeout: 60000 })
await ready(bad)
await shot(bad, 'desktop-looking')
await bad.getByRole('button', { name: 'Make the copy' }).and(bad.locator(':enabled')).waitFor({ timeout: 90000 })
await bad.getByRole('button', { name: /^Page 31/ }).click()
await ready(bad)
await shot(bad, 'desktop-long')

for (const [w, h] of [[1024, 768], [390, 844], [320, 640]]) {
  const p = await page(w, h, w < 500)
  await measure(p, String(w))
  await shot(p, `w${w}`)
  if (w === 390) {
    await shot(p, 'phone-full', true)
    await p.getByRole('button', { name: 'Make the copy' }).click()
    await p.getByRole('button', { name: /^Save/ }).waitFor({ timeout: 60000 })
    await p.waitForTimeout(400)
    await shot(p, 'phone-report')
  }
}
await browser.close()
console.log({ errors, overflow })
