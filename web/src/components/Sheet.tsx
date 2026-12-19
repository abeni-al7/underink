import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Box } from '@underink/core'
import { fromDrag, wordAt, type Mark } from '../lib/marks.ts'
import type { Found, PageInfo } from '../lib/protocol.ts'
import type { Reader } from '../lib/reader.ts'
import { TINT } from '../lib/tint.ts'

export type Tool = 'words' | 'box'
interface Props {
  reader: Reader
  page: number
  /** Width in which the page has to fit, in pixels. */
  width: number
  info?: PageInfo
  found?: readonly Found[]
  marks?: readonly Mark[]
  light?: boolean
  tool?: Tool
  lit?: string | null
  label: string
  onMark?(m: Mark): void
  onUnmark?(id: string): void
}

type View = { width: number; height: number; scale: number; box(b: Box): { x: number; y: number; width: number; height: number }; back(x: number, y: number): { x: number; y: number } }

/** One page as paper, with what lies on it. */
export function Sheet({ reader, page, width, info, found = [], marks = [], light = false, tool = 'words', lit, label, onMark, onUnmark }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [view, setView] = useState<View | null>(null)
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const [over, setOver] = useState<Box | null>(null)

  useEffect(() => {
    let stop = false
    let job: { cancel(): void; promise: Promise<void> } | null = null
    void (async () => {
      const p = await reader.getPage(page + 1)
      const natural = p.getViewport({ scale: 1 })
      const scale = width / natural.width
      const sharp = Math.min(2, window.devicePixelRatio || 1)
      const viewport = p.getViewport({ scale })
      if (stop || !canvas.current) return
      // The new picture is drawn out of sight first, so that the page does not blink.
      const draft = document.createElement('canvas')
      const full = p.getViewport({ scale: scale * Math.max(1.25, sharp) })
      draft.width = Math.round(full.width)
      draft.height = Math.round(full.height)
      job = p.render({ canvas: draft, viewport: full })
      try {
        await job.promise
      } catch {
        return
      }
      if (stop || !canvas.current) return
      canvas.current.width = draft.width
      canvas.current.height = draft.height
      canvas.current.getContext('2d')!.drawImage(draft, 0, 0)
      setView({
        width: viewport.width,
        height: viewport.height,
        scale,
        box(b) {
          const [x0, y0] = viewport.convertToViewportPoint(b.x0, b.y0) as [number, number]
          const [x1, y1] = viewport.convertToViewportPoint(b.x1, b.y1) as [number, number]
          return { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) }
        },
        back(x, y) {
          const [a, b] = viewport.convertToPdfPoint(x, y) as [number, number]
          return { x: a, y: b }
        },
      })
    })()
    return () => {
      stop = true
      job?.cancel()
    }
  }, [reader, page, width])

  // With the keys: from word to word, or a box that is moved and sized.
  const [spot, setAt] = useState<number | null>(null)
  const [frame, setFrame] = useState<Box | null>(null)
  const [heard, setHeard] = useState('')
  useEffect(() => {
    setAt(null)
    setFrame(null)
  }, [page, tool, info])
  const key = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!onMark || !info) return
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key] as [number, number] | undefined
    const id = `h${Date.now().toString(36)}`
    if (e.key === 'Escape') {
      setAt(null)
      setFrame(null)
      return
    }
    if (!step && e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    if (tool === 'box') {
      const v = info.view
      const now = frame ?? { x0: (v.x0 + v.x1) / 2 - 50, x1: (v.x0 + v.x1) / 2 + 50, y0: (v.y0 + v.y1) / 2 - 12, y1: (v.y0 + v.y1) / 2 + 12 }
      if (step) {
        const [dx, dy] = [step[0] * 6, step[1] * 6]
        // The top left corner stays when the box is sized.
        setFrame(!frame ? now : e.shiftKey ? { ...now, x1: Math.max(now.x0 + 6, now.x1 + dx), y0: Math.min(now.y1 - 6, now.y0 + dy) } : { x0: now.x0 + dx, x1: now.x1 + dx, y0: now.y0 + dy, y1: now.y1 + dy })
        setHeard(e.shiftKey ? 'Box sized' : 'Box moved')
      } else if (frame) {
        onMark({ id, page, boxes: [frame], text: '', from: 'hand' })
        setFrame(null)
        setHeard('Area marked')
      }
      return
    }
    const { words } = info
    if (!words.length) return setHeard('This page has no words. Use Box.')
    const i = spot ?? (step ? -1 : 0)
    const w = words[i]
    if (!step) {
      if (!w) return
      onMark({ id, page, boxes: [w.box], text: w.text, from: 'hand' })
      return setHeard(`${w.text}, marked`)
    }
    let next = i + step[0]
    if (step[1] && w) {
      const mid = (w.box.x0 + w.box.x1) / 2
      const line = words.filter((x) => x.line === w.line - step[1])
      const near = line.sort((a, b) => Math.abs((a.box.x0 + a.box.x1) / 2 - mid) - Math.abs((b.box.x0 + b.box.x1) / 2 - mid))[0]
      next = near ? words.indexOf(near) : i
    }
    next = Math.min(words.length - 1, Math.max(0, next))
    setAt(next)
    setHeard(words[next]!.text)
  }

  const can = !!onMark && !!info && !!view
  const at = (e: PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (!can || e.button || (e.target as Element).closest('[data-mark]')) return
    // With a finger the page has to scroll. There a tap takes a word, and the box tool draws.
    if (e.pointerType === 'touch' && tool === 'words') return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = at(e)
    setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y })
  }
  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (!can) return
    const p = at(e)
    if (drag) setDrag({ ...drag, x1: p.x, y1: p.y })
    else if (tool === 'words') {
      const q = view.back(p.x, p.y)
      setOver(wordAt(info, q.x, q.y)?.box ?? null)
    }
  }
  const up = (e: PointerEvent<SVGSVGElement>) => {
    if (!can) return
    const p = at(e)
    const d = drag
    setDrag(null)
    if (!d && (e.target as Element).closest('[data-mark]')) return
    const small = !d || Math.hypot(d.x1 - d.x0, d.y1 - d.y0) < 5
    const id = `h${Date.now().toString(36)}`
    if (small) {
      const q = view.back(p.x, p.y)
      const w = tool === 'words' ? wordAt(info, q.x, q.y) : undefined
      if (w) onMark({ id, page, boxes: [w.box], text: w.text, from: 'hand' })
      return
    }
    const [a, b] = [view.back(d!.x0, d!.y0), view.back(d!.x1, d!.y1)]
    const r: Box = { x0: Math.max(info.view.x0, Math.min(a.x, b.x)), x1: Math.min(info.view.x1, Math.max(a.x, b.x)), y0: Math.max(info.view.y0, Math.min(a.y, b.y)), y1: Math.min(info.view.y1, Math.max(a.y, b.y)) }
    onMark(tool === 'words' ? fromDrag(page, info, r, id) : { id, page, boxes: [r], text: '', from: 'hand' })
  }

  const marked = new Set(marks.map((m) => m.id))
  return (
    <div className="sheet" style={{ width, height: view?.height ?? width * 1.414 }} aria-busy={!view}>
      <canvas ref={canvas} role="img" aria-label={label} />
      {view && (
        <svg
          className={`over ${can ? `tool-${tool}` : ''}`}
          width={view.width}
          height={view.height}
          {...(can && {
            tabIndex: 0,
            role: 'application',
            'aria-label': tool === 'words' ? `Words of page ${page + 1}. Arrow keys go from word to word, Enter marks the word.` : `Page ${page + 1}. Arrow keys move a box, with Shift they size it, Enter marks what is in it.`,
            onKeyDown: key,
          })}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => setDrag(null)}
          onPointerLeave={() => setOver(null)}
        >
          <defs>
            <pattern id={`tint${page}`} width="48" height="48" patternUnits="userSpaceOnUse" patternTransform="scale(0.6)">
              <path className="tint-lines" d={TINT} />
            </pattern>
          </defs>
          {over && !drag && <rect className="hover" {...view.box(over)} />}
          {light && found.map((f) => !marked.has(f.id) && <rect key={f.id} className={`found-ground ${lit === f.id ? 'in-hand' : ''}`} {...view.box(f.region)} />)}
          {marks.map((m) =>
            m.boxes.map((b, i) => {
              const r = view.box(b)
              return (
                <g key={`${m.id}-${i}`} data-mark className={`mark ${light ? 'lit' : ''} ${lit === m.id ? 'in-hand' : ''}`} onClick={() => onUnmark?.(m.id)}>
                  <title>{`Marked to be cut${m.text ? `: ${m.text}` : ''}. Press to take the mark off.`}</title>
                  <rect className="ground" {...r} />
                  <rect className="tint-cover" {...r} fill={`url(#tint${page})`} />
                  <rect className="frame" {...r} />
                </g>
              )
            }),
          )}
          {light &&
            found.map((f) => {
              const t = view.box(f.box)
              const upright = t.width > t.height * 0.6
              return (
                <g key={f.id} className={`found ${marked.has(f.id) ? 'is-marked' : ''} ${lit === f.id ? 'in-hand' : ''}`}>
                  {upright && (
                    <>
                      <text className="halo" x={t.x} y={t.y + t.height * 0.78} fontSize={t.height * 0.84} textLength={t.width} lengthAdjust="spacingAndGlyphs">{f.text || '?'}</text>
                      <text x={t.x} y={t.y + t.height * 0.78} fontSize={t.height * 0.84} textLength={t.width} lengthAdjust="spacingAndGlyphs">{f.text || '?'}</text>
                    </>
                  )}
                </g>
              )
            })}
          {spot !== null && info?.words[spot] && <rect className="cursor" {...view.box(info.words[spot]!.box)} />}
          {frame && <rect className="cursor" {...view.box(frame)} />}
          {drag && <rect className="drag" x={Math.min(drag.x0, drag.x1)} y={Math.min(drag.y0, drag.y1)} width={Math.abs(drag.x1 - drag.x0)} height={Math.abs(drag.y1 - drag.y0)} />}
        </svg>
      )}
      <p className="heard" role="status">
        {heard}
      </p>
    </div>
  )
}
