// Records the demo video from a running site:
//   node scripts/record-demo.mjs [url] [out-dir]
// Writes a .webm; docs/media holds the mp4 and gif made from it with ffmpeg.

import { chromium } from 'playwright'

const url = (process.argv[2] ?? 'https://underink.vercel.app').replace(/\/$/, '')
const out = process.argv[3] ?? 'demo-out'
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: out, size: { width: 1440, height: 900 } } })
const p = await context.newPage()
const press = async (target) => {
  await target.hover()
  await pause(350)
  await target.click()
}
const light = p.getByRole('button', { name: 'Hold to the light' })
const make = p.getByRole('button', { name: 'Make the copy' })

await p.goto(url)
await make.and(p.locator(':enabled')).waitFor({ timeout: 60000 })
// The letter as everyone sees it, and then against the light.
await light.click()
await pause(2600)
await press(light)
await pause(3200)

// White words in a table.
await press(p.getByRole('button', { name: 'Page 2', exact: false }).first())
await pause(2600)
await press(p.getByRole('button', { name: /^Mark Pelle Aas/ }))
await pause(1200)

// The copy, and what is still in it.
await press(make)
await p.getByRole('heading', { name: /opened again/ }).waitFor({ timeout: 60000 })
await pause(4200)
await press(p.getByRole('button', { name: 'Mark them there too' }))
await pause(2400)
await press(make)
await p.getByRole('heading', { name: /opened again/ }).waitFor({ timeout: 60000 })
await pause(3000)
await press(p.getByRole('button', { name: /^Page 1/ }).first())
await pause(2600)
await press(p.getByRole('button', { name: 'Before', exact: true }))
await pause(1800)
await press(p.getByRole('button', { name: 'Copy', exact: true }))
await pause(2600)
await context.close()
await browser.close()
