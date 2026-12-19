import type { Answers, Ask, FromWorker } from './protocol.ts'
import { photograph, type Reader } from './reader.ts'

/** Talks to the worker that holds the file. When the worker needs a page as a picture, the reader draws it. */
export class Engine {
  #worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  #next = 0
  #open = new Map<number, { done(v: unknown): void; fail(e: Error): void }>()
  reader: Reader | null = null

  constructor() {
    this.#worker.onmessage = async (e: MessageEvent<FromWorker>) => {
      const m = e.data
      if ('photo' in m) {
        const bytes = await (this.reader ? photograph(this.reader, m.page, m.black) : Promise.resolve(null)).catch(() => null)
        this.#worker.postMessage({ photo: m.photo, bytes })
        return
      }
      const o = this.#open.get(m.id)
      this.#open.delete(m.id)
      if (m.ok) o?.done(m.value)
      else o?.fail(new Error(m.error))
    }
    this.#worker.onerror = (e) => {
      for (const o of this.#open.values()) o.fail(new Error(e.message || 'The part that reads the file has stopped.'))
      this.#open.clear()
    }
  }

  ask<K extends Ask['do']>(m: Extract<Ask, { do: K }>): Promise<Answers[K]> {
    return new Promise((done, fail) => {
      const id = ++this.#next
      this.#open.set(id, { done: done as (v: unknown) => void, fail })
      const move = 'look' in m && m.look ? [m.look.data.buffer as ArrayBuffer] : []
      this.#worker.postMessage({ ...m, id }, move)
    })
  }

  close(): void {
    this.#worker.terminate()
  }
}
