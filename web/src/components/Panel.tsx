import { Plus, Search, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { fromFound } from '../lib/marks.ts'
import type { Found } from '../lib/protocol.ts'
import type { FileState } from '../lib/useFile.ts'
import { PLACE, WHY, many, pagesOf, silence, silent } from '../lib/words.ts'

interface Props {
  state: FileState
  close: boolean
  notes: boolean
  /** The reader comes back from the report, so the heading takes the focus. */
  back: boolean
  onClose(v: boolean): void
  onNotes(v: boolean): void
  onGo(page: number, lit?: string): void
}

function Row({ f, marked, still, onMark, onUnmark, onGo }: { f: Found; marked: boolean; still: boolean; onMark(): void; onUnmark(): void; onGo(): void }) {
  return (
    <li className={marked ? 'row marked' : 'row'}>
      <button type="button" className="say" onClick={onGo}>
        <span className="text">{f.text || 'Letters without names'}</span>
        <span className="why">
          Page {f.page + 1}, {WHY[f.why]}
        </span>
      </button>
      <button type="button" className={marked ? 'toggle on' : 'toggle'} aria-pressed={marked} aria-label={`Mark ${f.text || 'letters without names'}, page ${f.page + 1}`} disabled={still} onClick={marked ? onUnmark : onMark}>
        {marked ? 'Marked' : 'Mark'}
      </button>
    </li>
  )
}

/** Finds a name on all pages and marks it everywhere. */
function Everywhere({ state, onGo }: { state: FileState; onGo: Props['onGo'] }) {
  const [what, setWhat] = useState('')
  const [said, setSaid] = useState('')
  const line = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (said) line.current?.scrollIntoView({ block: 'nearest' })
  }, [said, state.marks])
  const go = async (e: FormEvent) => {
    e.preventDefault()
    if (!what.trim() || state.working) return
    const { marked, before } = await state.markAll([what])
    if (marked.length) onGo(Math.min(...marked))
    const quiet = silent(state.file!.pages)
    const answer = marked.length
      ? `${many(marked.length, 'place')} marked on ${pagesOf([...new Set(marked)].sort((a, b) => a - b))}.${before ? ` ${many(before, 'place was', 'places were')} marked before.` : ''}`
      : before
        ? `${before === 1 ? 'The one place was' : `All ${before} places were`} marked before.`
        : `\u201c${what.trim()}\u201d is not in the text of this file.`
    setSaid(`${answer} ${quiet.length ? silence(quiet) : 'Writing that is only part of a picture is not found.'}`)
  }
  return (
    <form className="everywhere" onSubmit={go}>
      <label htmlFor="what">A name or number, on all pages</label>
      <div className="field">
        <input id="what" value={what} autoComplete="off" spellCheck={false} onChange={(e) => setWhat(e.target.value)} />
        <button type="submit" disabled={!what.trim() || state.working}>
          <Search aria-hidden size={16} />
          Mark all
        </button>
      </div>
      <p className="said" role="status" ref={line}>
        {said}
      </p>
    </form>
  )
}

export function Panel({ state, close, notes, back, onClose, onNotes, onGo }: Props) {
  const { found, marks, places, busy, working, missed } = state
  const head = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (back) head.current?.focus()
  }, [back])
  const quiet = silent(state.file!.pages)
  const marked = new Set(marks.map((m) => m.id))
  const own = marks.filter((m) => m.from !== 'found')
  const open = found.filter((f) => !marked.has(f.id))
  const looking = busy?.what === 'look'
  return (
    <div className="lists">
      <section aria-labelledby="h-found">
        <div className="title">
          <h2 id="h-found" ref={head} tabIndex={-1}>Hidden, but still there</h2>
          {open.length > 1 && (
            <button type="button" className="quiet" disabled={working} onClick={() => state.addMarks(open.map(fromFound))}>
              Mark the other {open.length}
            </button>
          )}
        </div>
        {looking && (
          <p className="progress" role="status">
            Holding page {Math.min(busy.done + 1, busy.of)} of {busy.of} to the light
          </p>
        )}
        {missed.length > 0 && (
          <p className="warn">
            {missed.length === 1 ? 'Page' : 'Pages'} {missed.map((p) => p + 1).join(', ')} could not be checked.{' '}
            <button type="button" className="quiet" onClick={state.lookAgain}>
              Try again
            </button>
          </p>
        )}
        {quiet.length > 0 && <p className="warn">{silence(quiet)}</p>}
        {!found.length && !looking && !missed.length && quiet.length < state.file!.pages.length && <p className="none">No hidden words were found. If something on these pages has to go, mark it on the page or search for it below.</p>}
        <ul>
          {found.map((f) => (
            <Row key={f.id} f={f} marked={marked.has(f.id)} still={working} onMark={() => state.addMark(fromFound(f))} onUnmark={() => state.removeMark(f.id)} onGo={() => onGo(f.page, f.id)} />
          ))}
        </ul>
      </section>

      <section aria-labelledby="h-own">
        <h2 id="h-own">Mark more</h2>
        <Everywhere state={state} onGo={onGo} />
        {own.length > 0 && (
          <ul className="own">
            {own.map((m) => (
              <li key={m.id} className="row marked">
                <button type="button" className="say" onClick={() => onGo(m.page, m.id)}>
                  <span className="text">{m.text || 'An area'}</span>
                  <span className="why">Page {m.page + 1}</span>
                </button>
                <button type="button" className="off" disabled={working} aria-label={`Take the mark off ${m.text || 'the area'} on page ${m.page + 1}`} onClick={() => state.removeMark(m.id)}>
                  <X aria-hidden size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {!own.length && (
          <p className="none">
            <Plus aria-hidden size={14} /> Or press a word on the page, or drag across several.
          </p>
        )}
      </section>

      {places.length > 0 && (
        <section aria-labelledby="h-places">
          <h2 id="h-places">Elsewhere in the file</h2>
          <ul className="places">
            {places.map((p, i) => (
              <li key={i}>
                <p className="what">
                  {PLACE[p.kind].name}
                  {p.kind === 'title' && `: ${p.name.toLowerCase()}`}
                  {p.kind === 'layer' && `: ${p.name}`}
                  {p.page !== undefined && `, page ${p.page + 1}`}
                </p>
                {p.kind === 'revision' && (p.text ? <p className="quote">{p.text}</p> : <p className="why">It says nothing that this version does not say.</p>)}
                {p.kind !== 'revision' && p.text && <p className="quote">{p.text}</p>}
                {p.kind === 'attachment' && <p className="quote">{p.name}</p>}
                <p className="why">{p.kind === 'note' && notes ? 'Not in the copy' : PLACE[p.kind].fate}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="h-how">
        <h2 id="h-how">How the copy is made</h2>
        <label className="option">
          <input type="checkbox" checked={close} disabled={working} onChange={(e) => onClose(e.target.checked)} />
          <span>
            Make all bars the same width
            <small>The line closes up behind the bar. Otherwise the gap is as wide as the name was, and that can be enough to tell who it was.</small>
          </span>
        </label>
        <label className="option">
          <input type="checkbox" checked={notes} disabled={working} onChange={(e) => onNotes(e.target.checked)} />
          <span>
            Take out all notes and comments
            <small>Otherwise only those under a mark go, and those that repeat a cut word.</small>
          </span>
        </label>
      </section>
    </div>
  )
}
