// Everything the page knows about the open file, and the steps from opening it to a checked copy.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Place } from '@underink/core'
import { Engine } from './engine.ts'
import { across, areaOf, fresh, fromFound, regionsOf, type Mark } from './marks.ts'
import type { Checked, Found, PageInfo } from './protocol.ts'
import { lookAt, read, under, type Reader } from './reader.ts'
import type { Seen } from './words.ts'

export interface OpenFile {
  name: string
  example: boolean
  pages: PageInfo[]
  locked: boolean
  reader: Reader
}
export interface Copy {
  checked: Checked
  seen: Seen
  reader: Reader
  name: string
}
export type Busy = { what: 'look'; done: number; of: number } | { what: 'cut' } | { what: 'check' } | null

/** Words that somebody meant to hide. They are marked from the start. */
const MEANT = new Set(['covered', 'note', 'scan layer'])

export function useFile() {
  const engine = useRef<Engine | null>(null)
  /** Counts the files that were opened, and the attempts to open one. A slow answer for an older one is dropped. */
  const turn = useRef(0)
  const attempt = useRef(0)
  const [file, setFile] = useState<OpenFile | null>(null)
  const [found, setFound] = useState<Found[]>([])
  const [places, setPlaces] = useState<Place[]>([])
  const [marks, setMarks] = useState<Mark[]>([])
  const [past, setPast] = useState<Mark[][]>([])
  const [copy, setCopy] = useState<Copy | null>(null)
  const [busy, setBusy] = useState<Busy>(null)
  const [opening, setOpening] = useState(true)
  /** Pages that were not held to the light, because something went wrong there. */
  const [missed, setMissed] = useState<number[]>([])
  const [fault, setFault] = useState<string | null>(null)
  const [locked, setLocked] = useState<{ bytes: Uint8Array; name: string; wrong: boolean } | null>(null)

  const look = useCallback(async (e: Engine, reader: Reader, pages: readonly number[], of: number) => {
    const mine = turn.current
    const here = () => turn.current === mine
    const failed: number[] = []
    setMissed([])
    for (const [n, i] of pages.entries()) {
      setBusy({ what: 'look', done: i, of })
      try {
        const list = await e.ask({ do: 'look', page: i, look: await lookAt(reader, i) })
        if (!here()) return
        if (list.length) {
          setFound((f) => [...f, ...list].sort((a, b) => a.page - b.page))
          setMarks((m) => [...m, ...list.filter((x) => MEANT.has(x.why)).map(fromFound)])
        }
      } catch {
        if (!here()) return
        failed.push(i)
      }
      if (n === pages.length - 1) setBusy(null)
    }
    setMissed(failed)
  }, [])

  const start = useCallback(
    async (bytes: Uint8Array, name: string, example = false, password?: string) => {
      const mine = ++attempt.current
      const e = new Engine()
      const late = () => attempt.current !== mine
      setFault(null)
      setOpening(true)
      try {
        const r = await e.ask({ do: 'open', bytes, ...(password !== undefined && { password }) })
        if (late()) return e.close()
        if ('password' in r) {
          e.close()
          setLocked({ bytes, name, wrong: password !== undefined })
          return
        }
        const reader = await read(bytes, password)
        if (late()) return e.close()
        // Only now does the file that was open before give way.
        turn.current++
        engine.current?.close()
        engine.current = e
        e.reader = reader
        const file = turn.current
        setLocked(null)
        setFile({ name, example, pages: r.pages, locked: r.locked, reader })
        setFound([])
        setMarks([])
        setPast([])
        setCopy(null)
        setPlaces([])
        void e.ask({ do: 'places' }).then((p) => turn.current === file && setPlaces(p), () => {})
        void look(e, reader, r.pages.map((_, i) => i), r.pages.length)
      } catch (x) {
        e.close()
        if (late()) return
        setFault(/No PDF header|parse|Invalid PDF|undefined/i.test(String(x)) ? `${name} could not be read as a PDF. It may be damaged, or be another kind of file.` : `${name} could not be opened: ${x instanceof Error ? x.message : String(x)}`)
      } finally {
        if (!late()) setOpening(false)
      }
    },
    [look],
  )

  const example = useCallback(async () => {
    try {
      const r = await fetch('example.pdf')
      if (!r.ok) throw new Error()
      await start(new Uint8Array(await r.arrayBuffer()), 'Answer to request 2026-118.pdf', true)
    } catch {
      setOpening(false)
      setFault('The example could not be loaded. You can still open a PDF of your own.')
    }
  }, [start])

  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    void example()
  }, [example])

  const openFile = async (f: File) => {
    if (f.size > 150 * 2 ** 20) return setFault(`${f.name} is larger than 150 MB, which is more than a browser can hold while it works on it.`)
    await start(new Uint8Array(await f.arrayBuffer()), f.name)
  }

  /** Every change to the marks makes the copy old, and can be taken back. */
  const working = busy?.what === 'cut' || busy?.what === 'check'
  const change = (next: (m: Mark[]) => Mark[]) => {
    // The copy is being made from the marks as they are.
    if (working) return
    const after = next(marks)
    if (after === marks) return
    setPast((p) => [...p.slice(-49), marks])
    setMarks(after)
    setCopy(null)
  }
  const undo = () => {
    const last = past.at(-1)
    if (!last || working) return
    setPast(past.slice(0, -1))
    setMarks(last)
    setCopy(null)
  }

  const addMark = (m: Mark) => change((all) => [...all.filter((x) => x.page !== m.page || !x.boxes.every((b) => m.boxes.some((c) => across(b, c) > 0.9 * areaOf(b)))), m])
  const addMarks = (list: Mark[]) => change((all) => (list.length ? [...all, ...list.filter((m) => !all.some((x) => x.id === m.id))] : all))
  const removeMark = (id: string) => change((all) => all.filter((m) => m.id !== id))

  /** Marks every place where one of the words stands. A hidden find that is touched is marked whole, so that no half of a name stays. */
  const markAll = async (words: readonly string[], whole: readonly Mark[] = []): Promise<{ marked: number[]; before: number }> => {
    const hits = (await Promise.all(words.map((what) => engine.current!.ask({ do: 'search', what })))).flat()
    const add: Mark[] = [...whole]
    const all = () => [...marks, ...add]
    const stamp = Date.now().toString(36)
    let before = 0
    for (const h of hits) {
      if (!fresh(all(), [h]).length) {
        before++
        continue
      }
      const under = found.filter((f) => f.page === h.page && !all().some((m) => m.id === f.id) && h.boxes.some((b) => across(f.box, b) > 0.5 * areaOf(b)))
      add.push(...under.map(fromFound))
      if (fresh(all(), [h]).length) add.push({ id: `s${stamp}-${add.length}`, page: h.page, boxes: h.boxes, text: h.text, from: 'search' })
    }
    addMarks(add)
    return { marked: add.map((m) => m.page), before }
  }

  const make = async (options: { close: boolean; notes: boolean }) => {
    const e = engine.current
    if (!e || !file || busy) return
    const mine = turn.current
    setFault(null)
    setBusy({ what: 'cut' })
    try {
      const checked = await e.ask({ do: 'redact', regions: regionsOf(marks), phrases: marks.map((m) => m.text), ...options })
      if (turn.current !== mine) return
      setBusy({ what: 'check' })
      const reader = await read(checked.bytes)
      const seen: Seen = { under: [], hidden: [] }
      for (const p of checked.pages) {
        for (const text of await under(reader, p.page, p.bars)) seen.under.push({ page: p.page, text })
        if (p.pictured.length) continue
        for (const f of await e.ask({ do: 'relook', page: p.page, look: await lookAt(reader, p.page) })) seen.hidden.push({ page: p.page, text: f.text })
      }
      // On pages without a cut nothing has changed: what was hidden there still is.
      const cut = new Set(checked.pages.map((p) => p.page))
      for (const f of found) if (!cut.has(f.page)) seen.hidden.push({ page: f.page, text: f.text })
      if (turn.current !== mine) return
      setCopy({ checked, seen, reader, name: file.name.replace(/\.pdf$/i, '') + ' (cut).pdf' })
    } catch (x) {
      if (turn.current === mine) setFault(`No copy was made: ${x instanceof Error ? x.message : String(x)}`)
    } finally {
      if (turn.current === mine) setBusy(null)
    }
  }

  return {
    file, found, places, marks, copy, busy, working, opening, missed, fault, locked,
    openFile, example, addMark, addMarks, removeMark, markAll, make, undo,
    lookAgain: () => engine.current && file && void look(engine.current, file.reader, missed, file.pages.length),
    canUndo: past.length > 0,
    unlock: (password: string) => locked && start(locked.bytes, locked.name, false, password),
    forget: () => setLocked(null),
    hush: () => setFault(null),
    refuse: setFault,
    dropCopy: () => setCopy(null),
  }
}
export type FileState = ReturnType<typeof useFile>
