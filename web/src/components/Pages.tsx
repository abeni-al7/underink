import { useEffect, useRef } from 'react'
import type { Reader } from '../lib/reader.ts'

function Small({ reader, page }: { reader: Reader; page: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!
    let stop = false
    const seen = new IntersectionObserver(async ([e]) => {
      if (!e?.isIntersecting) return
      seen.disconnect()
      const p = await reader.getPage(page + 1)
      const v = p.getViewport({ scale: 1 })
      const viewport = p.getViewport({ scale: 132 / v.width })
      if (stop) return
      c.width = viewport.width
      c.height = viewport.height
      await p.render({ canvas: c, viewport }).promise.catch(() => {})
    })
    seen.observe(c)
    return () => {
      stop = true
      seen.disconnect()
    }
  }, [reader, page])
  return <canvas ref={ref} aria-hidden="true" />
}

interface Props {
  reader: Reader
  count: number
  now: number
  open: ReadonlyMap<number, number>
  marked: ReadonlyMap<number, number>
  onGo(page: number): void
}
/** The pages of the file, each with how much can still be read on it. */
export function Pages({ reader, count, now, open, marked, onGo }: Props) {
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const el = list.current
    const item = el?.children[now] as HTMLElement | undefined
    if (!el || !item) return
    // Only the list itself may scroll, never the page round it.
    if (el.scrollHeight > el.clientHeight) el.scrollTop = item.offsetTop - el.clientHeight / 2 + item.clientHeight / 2
    if (el.scrollWidth > el.clientWidth) el.scrollLeft = item.offsetLeft - el.clientWidth / 2 + item.clientWidth / 2
  }, [now])
  return (
    <nav className="pages" aria-label="Pages">
      <ol ref={list}>
        {Array.from({ length: count }, (_, i) => {
          const [o, m] = [open.get(i) ?? 0, marked.get(i) ?? 0]
          return (
            <li key={i}>
              <button type="button" aria-current={i === now ? 'page' : undefined} onClick={() => onGo(i)} aria-label={`Page ${i + 1}${o ? `, ${o} still readable` : ''}${m ? `, ${m} marked` : ''}`}>
                <Small reader={reader} page={i} />
                <span className="n">{i + 1}</span>
                {o > 0 && <span className="label-count">{o}</span>}
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
