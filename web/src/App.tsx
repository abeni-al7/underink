import { ChevronLeft, ChevronRight, FileUp, Lightbulb, Minus, Plus, Square, TextCursor, TriangleAlert, Undo2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { Pages } from './components/Pages.tsx'
import { Panel } from './components/Panel.tsx'
import { Report } from './components/Report.tsx'
import { Sheet, type Tool } from './components/Sheet.tsx'
import { useFile } from './lib/useFile.ts'
import { many } from './lib/words.ts'

const ZOOMS = [1, 1.35, 1.8, 2.5]

export function App() {
  const state = useFile()
  const { file, found, marks, copy, busy, working, fault, locked } = state
  const [page, setPage] = useState(0)
  const [lit, setLit] = useState<string | null>(null)
  const [light, setLight] = useState(true)
  const [tool, setTool] = useState<Tool>('words')
  const [zoom, setZoom] = useState(0)
  const [close, setClose] = useState(true)
  const [notes, setNotes] = useState(false)
  const [side, setSide] = useState<'before' | 'copy'>('before')
  const [dropping, setDropping] = useState(false)
  const [back, setBack] = useState(false)
  const [room, setRoom] = useState(0)
  const desk = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const el = desk.current
    if (!el) return
    const watch = new ResizeObserver(() => setRoom(el.clientWidth))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    setPage(0)
    setLit(null)
  }, [file])
  useEffect(() => {
    if (copy) setBack(false)
  }, [copy])
  useEffect(() => setSide(copy ? 'copy' : 'before'), [copy])

  const go = useCallback((p: number, id?: string) => {
    setPage(p)
    setLit(id ?? null)
    if (desk.current) desk.current.scrollTop = 0
  }, [])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element).closest('input, textarea')) return
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault()
        state.undo()
      } else if (e.key === 'PageDown' && file) go(Math.min(file.pages.length - 1, page + 1))
      else if (e.key === 'PageUp' && file) go(Math.max(0, page - 1))
      else return
      e.preventDefault()
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })

  const take = (files: FileList | null) => {
    const f = files?.[0]
    if (!f) return
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) state.refuse(`${f.name} is not a PDF. Save it as a PDF first, then open that.`)
    else void state.openFile(f)
  }
  const drop = (e: DragEvent) => {
    e.preventDefault()
    setDropping(false)
    take(e.dataTransfer.files)
  }

  const byPage = useMemo(() => {
    const marked = new Set(marks.map((m) => m.id))
    const count = (list: readonly { page: number }[]) => list.reduce((m, x) => m.set(x.page, (m.get(x.page) ?? 0) + 1), new Map<number, number>())
    return { open: count(found.filter((f) => !marked.has(f.id))), marked: count(marks) }
  }, [found, marks])

  const showCopy = side === 'copy' && !!copy
  const width = Math.round(Math.min(760, Math.max(260, room - 48)) * ZOOMS[zoom]!)
  const summary = !marks.length ? 'Nothing is marked yet' : `${many(marks.length, 'place')} marked${byPage.open.size ? `, ${[...byPage.open.values()].reduce((a, b) => a + b, 0)} hidden left as they are` : ''}`

  return (
    <div
      className={dropping ? 'app dropping' : 'app'}
      onDragOver={(e) => {
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropping(false)}
      onDrop={drop}
    >
      <header>
        <h1>Underink</h1>
        <p className="file">
          {state.opening && file ? <span role="status">Opening the file</span> : file?.example ? <>An invented example. Your own file stays on this computer.</> : <span title={file?.name}>{file?.name}</span>}
        </p>
        {file && !file.example && (
          <button type="button" className="ghost" onClick={() => void state.example()}>
            Example
          </button>
        )}
        <button type="button" className="open" onClick={() => picker.current?.click()}>
          <FileUp aria-hidden size={18} />
          Open a PDF
        </button>
        <input ref={picker} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => (take(e.target.files), (e.target.value = ''))} />
      </header>

      {fault && (
        <div className="fault" role="alert">
          <TriangleAlert aria-hidden size={20} />
          <p>{fault}</p>
          <button type="button" aria-label="Close this message" onClick={state.hush}>
            <X aria-hidden size={18} />
          </button>
        </div>
      )}
      {locked && <Locked name={locked.name} wrong={locked.wrong} onTry={state.unlock} onLeave={state.forget} />}

      <main className={!file ? 'bare' : file.pages.length > 1 ? '' : 'single'}>
        {file && file.pages.length > 1 && <Pages reader={showCopy ? copy.reader : file.reader} count={file.pages.length} now={page} open={byPage.open} marked={byPage.marked} onGo={go} />}

        <div className="middle">
          {file && <div className="tools" role="toolbar" aria-label="Page tools">
            {copy ? (
              <div className="seg" role="group" aria-label="Which file">
                <button type="button" aria-pressed={side === 'before'} onClick={() => setSide('before')}>
                  Before
                </button>
                <button type="button" aria-pressed={side === 'copy'} onClick={() => setSide('copy')}>
                  Copy
                </button>
              </div>
            ) : (
              <div className="seg" role="group" aria-label="Mark with">
                <button type="button" aria-pressed={tool === 'words'} onClick={() => setTool('words')} title="Press a word, or drag across several">
                  <TextCursor aria-hidden size={16} />
                  Words
                </button>
                <button type="button" aria-pressed={tool === 'box'} onClick={() => setTool('box')} title="Drag a box over a picture, a signature or handwriting">
                  <Square aria-hidden size={16} />
                  Box
                </button>
              </div>
            )}
            {!showCopy && (
              <button type="button" className="tool light" aria-pressed={light} onClick={() => setLight(!light)}>
                <Lightbulb aria-hidden size={16} />
                Hold to the light
              </button>
            )}
            {!copy && (
              <button type="button" className="tool" disabled={!state.canUndo || working} onClick={state.undo} aria-label="Undo" title="Undo">
                <Undo2 aria-hidden size={16} />
              </button>
            )}
            <span className="gap" />
            <button type="button" className="tool wide-only" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)} aria-label="Smaller">
              <Minus aria-hidden size={16} />
            </button>
            <button type="button" className="tool wide-only" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)} aria-label="Larger">
              <Plus aria-hidden size={16} />
            </button>
            {file && file.pages.length > 1 && (
              <>
                <button type="button" className="tool" disabled={page === 0} onClick={() => go(page - 1)} aria-label="Page before">
                  <ChevronLeft aria-hidden size={16} />
                </button>
                <span className="where">
                  {page + 1} of {file.pages.length}
                </span>
                <button type="button" className="tool" disabled={page === file.pages.length - 1} onClick={() => go(page + 1)} aria-label="Next page">
                  <ChevronRight aria-hidden size={16} />
                </button>
              </>
            )}
          </div>}
          <div className="desk" ref={desk}>
            {file && room > 0 && (
              <Sheet
                key={showCopy ? 'copy' : 'before'}
                reader={showCopy ? copy.reader : file.reader}
                page={Math.min(page, file.pages.length - 1)}
                width={width}
                label={`Page ${page + 1} of the ${showCopy ? 'copy' : 'file'}`}
                {...(!showCopy && { info: file.pages[page]!, found: found.filter((f) => f.page === page), marks: marks.filter((m) => m.page === page), light, tool, lit })}
                {...(!showCopy && !working && { onMark: state.addMark, onUnmark: state.removeMark })}
              />
            )}
            {!file && (
              <div className="empty">
                {state.opening ? (
                  <p role="status">Opening the file</p>
                ) : (
                  <>
                    <p>Drop a PDF here, or open one. It is read on this computer and sent nowhere.</p>
                    <button type="button" className="quiet" onClick={() => void state.example()}>
                      Show the example
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {file && <aside aria-label={copy ? 'Report' : 'Marks'}>
          {copy ? (
            <Report
              state={state}
              onBack={() => {
                setBack(true)
                state.dropCopy()
              }}
              onGo={(p) => {
                setBack(true)
                go(p)
              }}
            />
          ) : (
            <>
              {file && <Panel state={state} close={close} notes={notes} back={back} onClose={setClose} onNotes={setNotes} onGo={go} />}
              {file && (
                <div className="act">
                  <p role="status">{busy?.what === 'cut' ? 'Cutting' : busy?.what === 'check' ? 'Reading the copy again' : summary}</p>
                  <button type="button" className="primary" disabled={!!busy} onClick={() => void state.make({ close, notes })}>
                    {working ? 'Making the copy' : 'Make the copy'}
                  </button>
                </div>
              )}
            </>
          )}
        </aside>}
      </main>
      {dropping && (
        <div className="drop" aria-hidden="true">
          <p>Drop the PDF to open it</p>
        </div>
      )}
    </div>
  )
}

function Locked({ name, wrong, onTry, onLeave }: { name: string; wrong: boolean; onTry(p: string): void; onLeave(): void }) {
  const [word, setWord] = useState('')
  const go = (e: FormEvent) => {
    e.preventDefault()
    if (word) onTry(word)
  }
  return (
    <form className="fault locked" onSubmit={go}>
      <label htmlFor="pass">{wrong ? `That password does not open ${name}.` : `${name} is locked.`} Password:</label>
      <input id="pass" type="password" autoFocus autoComplete="off" value={word} onChange={(e) => setWord(e.target.value)} />
      <button type="submit" className="open" disabled={!word}>
        Open
      </button>
      <button type="button" aria-label="Leave this file" onClick={onLeave}>
        <X aria-hidden size={18} />
      </button>
    </form>
  )
}
