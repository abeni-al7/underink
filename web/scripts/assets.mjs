// Puts the fonts, character maps and decoders of the PDF reader next to the app, so that nothing has to come from another server.
import { cpSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const from = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
const to = new URL('../public/pdfjs/', import.meta.url).pathname
rmSync(to, { recursive: true, force: true })
for (const d of ['standard_fonts', 'cmaps', 'wasm', 'iccs']) cpSync(join(from, d), join(to, d), { recursive: true })
