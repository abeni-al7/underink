import { Check, CircleAlert, Download, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { fromFound } from '../lib/marks.ts'
import type { FileState } from '../lib/useFile.ts'
import { many, pagesOf, passed, readable, report, unseen } from '../lib/words.ts'

interface Props {
  state: FileState
  onBack(): void
  onGo(page: number): void
}

const SIGN = {
  ok: <Check aria-label="In order" size={18} />,
  look: <CircleAlert aria-label="Please look" size={18} />,
  fault: <TriangleAlert aria-label="Fault" size={18} />,
}

/** What was looked for in the copy, and what was found. The copy is only handed out when nothing is under the bars. */
export function Report({ state, onBack, onGo }: Props) {
  const copy = state.copy!
  const { checked, seen } = copy
  const head = useRef<HTMLHeadingElement>(null)
  const [said, setSaid] = useState('')
  useEffect(() => {
    head.current?.focus({ preventScroll: true })
    head.current?.scrollIntoView({ block: 'start' })
  }, [])
  const good = passed(checked, seen)
  const hidden = unseen(seen)
  const rest = [...hidden, ...readable(checked, seen)]
  const save = () => {
    const url = URL.createObjectURL(new Blob([checked.bytes as BlobPart], { type: 'application/pdf' }))
    const a = document.createElement('a')
    a.href = url
    a.download = copy.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  const markRest = async () => {
    const marked = new Set(state.marks.map((m) => m.id))
    const open = state.found.filter((f) => !marked.has(f.id) && seen.hidden.some((h) => h.page === f.page && h.text === f.text))
    const { marked: on } = await state.markAll(rest.map((r) => r.word), open.map(fromFound))
    if (on.length) onGo(Math.min(...on))
    else setSaid('These words could not be found again in the original. Go back and mark them on the page, with Box if need be.')
  }
  return (
    <>
      <div className="lists">
        <section aria-labelledby="h-report" className="report">
          <h2 id="h-report" ref={head} tabIndex={-1}>
            {!good ? 'The copy did not pass' : checked.pages.length ? 'The copy was opened again and read' : 'Nothing was cut'}
          </h2>
          {!good && <p>Something that should be gone is still in it, so it is not offered for saving. Mark the place with Box and make the copy again.</p>}
          {good && !checked.pages.length && <p>No place was marked. The pages are as they were, and only the parts of the file that nobody sees were taken out.</p>}
          <ul className="checks">
            {report(checked, seen, { places: state.places, pages: state.file!.pages, locked: state.file!.locked }).map((l, i) => (
              <li key={i} className={l.state}>
                {SIGN[l.state]}
                <div>
                  <p>{l.text}</p>
                  {l.list && (
                    <ul className="rest">
                      {l.list.map((w) => (
                        <li key={w.word}>
                          <strong>{w.word}</strong> {pagesOf(w.pages)}
                        </li>
                      ))}
                    </ul>
                  )}
                  {l.more && <p className="why">{l.more}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="h-limits">
          <h2 id="h-limits">What no tool can hide for you</h2>
          <p className="prose">
            Where lines break, and how wide a table column is, was decided when the old words were still there. The words round a bar can also say who is meant. Read the copy once as somebody who knows the case.
          </p>
        </section>
      </div>
      <div className="act">
        {rest.length > 0 && (
          <>
            <p className="left" role="status">
              {said || (hidden.length ? `${many(hidden.length, 'hidden name or word', 'hidden names or words')} ${hidden.length === 1 ? 'is' : 'are'} still in this copy.` : `${many(rest.length, 'cut name or word', 'cut names or words')} can still be read in this copy.`)}
            </p>
            <button type="button" className="primary" onClick={markRest}>
              {rest.length === 1 ? 'Mark it there too' : 'Mark them there too'}
            </button>
          </>
        )}
        {good && (
          <button type="button" className={rest.length ? 'primary second' : 'primary'} onClick={save}>
            <Download aria-hidden size={18} />
            {rest.length ? `Save it with ${rest.length === 1 ? 'it' : 'them'} in` : 'Save the copy'}
          </button>
        )}
        <button type="button" className="quiet" onClick={onBack}>
          Back to the marks
        </button>
      </div>
    </>
  )
}
