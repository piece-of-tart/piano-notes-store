import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Play, RefreshCw, X } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { guideData } from '../app/content'
import { demoId } from '../collections'
import { duetExample, type Duet } from '../player/practice'
import type { Playback } from '../Playback'
import type { Score } from '../shared'
import { PageCanvas } from './PageCanvas'
import { ReadingOptions } from './ReadingOptions'
import { phrases } from './phrases'
import './sight-reading.css'

// Alternate the two collections without keeping a history of attempts.
// The pupil decides whether a particular piece is still unfamiliar.
const sequence = guideData.sightSequence.map(demoId)
export const SightNavigation = createContext<((path: string) => void) | undefined>(undefined)

export function canRead(score: Score) {
  return (
    score.owned &&
    score.price === 0 &&
    score.state === 'published' &&
    score.pages === 1 &&
    sequence.includes(score.id) &&
    phrases.get(score.id)?.every(({ cue }) => cue.end <= score.durationMs) === true &&
    !location.hash.startsWith('#exercise') &&
    !location.hash.startsWith('#lesson')
  )
}

// A single-use hint on the destination entry leaves the original URL intact.
// Switching again replaces this entry so Back still returns to the first score.
function another(id: string, browse: (path: string) => void, replace: boolean) {
  const next = sequence[(sequence.indexOf(id) + 1) % sequence.length]
  const path = '/?score=' + next
  if (replace && !location.hash) history.replaceState(history.state, '', path)
  browse(path)
  history.replaceState({ ...history.state, fromCatalog: true, sightRead: next }, '')
}

type Props = {
  score: Score
  pdf: PDFDocumentProxy
  p: Playback
  initialBar: number
  partner: Duet['hand']
  replace: boolean
  close: () => void
  compare: (first: number, partner: Duet['hand']) => void
}

export function SightReading({ score, pdf, p, initialBar, partner, replace, close, compare }: Props) {
  const browse = useContext(SightNavigation)
  const modal = useRef<HTMLDialogElement>(null)
  const [first, choose] = useState(initialBar === 5 ? 5 : 1)
  const [hand, setHand] = useState(partner)
  const [shown, setShown] = useState(0)
  const [error, setError] = useState(false)
  const [compact, setCompact] = useState(false)
  const options = phrases.get(score.id)!.filter(({ cue }) => cue.first === 1 || cue.first === 5)
  const phrase = options.find(({ cue }) => cue.first === first)!
  const example = duetExample(score.id, hand, undefined, first)
  useLayoutEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      className="reader-full sight-dialog"
      aria-label="Чтение с листа"
      ref={modal}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (compact) setCompact(false)
        else close()
      }}
    >
      <section className="score-reader sight-sheet" data-music-only={compact}>
        <header className="sight-heading">
          <div className="sight-title">
            <b>Чтение с листа</b>
            <span>{score.title}</span>
          </div>
          <ReadingOptions compact={compact} change={setCompact} />
          <button type="button" aria-label="Выйти из чтения с листа" onClick={close}>
            <X size={18} /> Выйти
          </button>
        </header>
        <div className="sight-task">
          <div className="sight-choices" role="group" aria-label="Такты для чтения">
            {options.map(({ cue }) => (
              <button
                key={cue.first}
                type="button"
                aria-label={'Такты ' + cue.label}
                aria-pressed={cue.first === first}
                onClick={() => {
                  if (cue.first === first) return
                  setShown(0)
                  setError(false)
                  choose(cue.first)
                }}
              >
                {cue.label}
              </button>
            ))}
          </div>
          <label className="sight-hand">
            <span aria-hidden="true">
              Играю {hand === 'left' ? 'правой' : 'левой'} <ChevronDown size={16} />
            </span>
            <select
              aria-label="Какой рукой играю"
              value={hand}
              onChange={(e) => setHand(e.target.value === 'left' ? 'left' : 'right')}
            >
              <option value="left">Правой рукой</option>
              <option value="right">Левой рукой</option>
            </select>
          </label>
          <p>Найдите первые ноты. Сыграйте четыре такта в своём темпе, без остановки.</p>
        </div>
        <div className="reader-paper" data-phrase="true">
          {error ? (
            <p role="alert">Не удалось показать такты. Попробуйте другую пьесу.</p>
          ) : (
            <PageCanvas
              key={first}
              pdf={pdf}
              phrase={phrase}
              page={1}
              shown={shown}
              setShown={setShown}
              zoom={100}
              turn={() => {}}
              setError={setError}
            />
          )}
        </div>
        <footer className="sight-actions">
          <p>
            Удалось сохранить пульс? В дуэте сначала прозвучат обе руки, затем{' '}
            {hand === 'left' ? 'только бас' : 'только мелодия'}.
          </p>
          <div>
            {browse && (
              <button type="button" className="sight-next" onClick={() => another(score.id, browse, replace)}>
                <RefreshCw size={16} /> Другая пьеса
              </button>
            )}
            <button
              type="button"
              className="sight-play"
              disabled={!shown || error || !example}
              onClick={() => {
                if (!example) return
                compare(first, hand)
                p.practice(score, example)
              }}
            >
              <Play size={16} fill="currentColor" /> Свериться в дуэте
            </button>
          </div>
        </footer>
      </section>
    </dialog>
  )
}
