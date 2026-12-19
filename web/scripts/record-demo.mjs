// Records the demo video from a running site:
//   node scripts/record-demo.mjs [url] [out-dir]
// Writes a .webm; docs/media holds the mp4 and gif made from it with ffmpeg.

import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'

const url = (process.argv[2] ?? 'https://foolscap-measure.vercel.app').replace(/\/$/, '')
const out = process.argv[3] ?? 'demo-out'
const example = JSON.parse(readFileSync(new URL('../src/lib/example.json', import.meta.url), 'utf8'))
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: out, size: { width: 1440, height: 900 } } })
const p = await context.newPage()
const lines = p.locator('.finds > li')
const at = ({ x, y }) =>
  p.evaluate(([x, y]) => {
    const i = document.querySelector('.stage image').getBoundingClientRect()
    return [i.left + (x / 2400) * i.width, i.top + (y / 1800) * i.height]
  }, [x, y])
const go = async (q, steps = 22) => p.mouse.move(...(await at(q)), { steps })
const press = async (q) => {
  await go(q)
  await pause(450)
  await p.mouse.down()
  await p.mouse.up()
  await pause(350)
}
const tool = (name) => p.locator('.tools').getByRole('button', { name, exact: true }).click()

// The example, with its real sizes beside the readings.
await p.goto(url)
await lines.nth(3).waitFor({ timeout: 60000 })
await pause(3500)

// One press traces the gasket and the holes in it.
await tool('Trace')
await press(example.gasket.at)
await lines.nth(4).waitFor({ timeout: 60000 })
await p.getByLabel('Name').fill('Gasket')
await p.getByLabel('Height above the sheet').fill('1')
await pause(3200)

// The short side of the block (46 mm), put down with the loupe.
await tool('Length')
await press({ x: 1985, y: 878 })
await press({ x: 2122, y: 990 })
await lines.nth(5).waitFor()
await pause(800)
await p.getByLabel('Height above the sheet').fill('22')
await pause(2400)

// The inner corner of the bracket, a right angle.
await tool('Angle')
for (const [x, y] of [[320, 944], [577, 824], [636, 955]]) await press({ x, y })
await p.getByLabel('Height above the sheet').fill('5')
await pause(2000)

// The shape in true size.
await lines.nth(4).locator('.line').click()
await p.getByRole('button', { name: /as DXF/ }).scrollIntoViewIfNeeded()
await pause(1500)
await p.getByRole('button', { name: /as DXF/ }).hover()
await pause(2200)

await context.close()
await browser.close()
console.log(`video written to ${out}`)
