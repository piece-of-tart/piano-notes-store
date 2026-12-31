import { keyName, symbol } from '../tonality/keys'
import { useState, useLayoutEffect, useRef } from 'react'
import { ChevronDown, Piano, TriangleAlert } from 'lucide-react'
import { Difficulty } from '../shared/ScoreControls'
import { clock, editionCredit, levels, price, type Score } from '../shared'
import { catalogKeys, currentKeys, keyCode, mismatch, rememberKeys, spanLabel, type Keys } from './keyboard'
import { InstrumentPicker, RangeInfo, scaleFor } from './Keyboard'
import { themeVersions } from './themes'

export function useComparison(id: string, pending: boolean) {
  const [expanded, show] = useState(false)
  const [instrument, setInstrument] = useState(currentKeys)
  const [filter] = useState(catalogKeys)
  const selected = useRef<HTMLButtonElement>(null)
  const previous = useRef(id)
  useLayoutEffect(() => {
    if (!pending && previous.current !== id) {
      selected.current?.focus({ preventScroll: true })
      previous.current = id
    }
  }, [id, pending])
  function change(keys: Keys) {
    setInstrument(keys)
    if (!filter) rememberKeys(keys)
  }
  return { expanded, show, instrument, change, selected, filter }
}

type Comparison = ReturnType<typeof useComparison>

function ComparePicker({ comparison }: { comparison: Comparison }) {
  const { instrument, change, filter } = comparison
  return (
    <>
      <InstrumentPicker value={instrument} change={change} />
      {filter && keyCode(filter) !== keyCode(instrument) && (
        <p className="range-hint" role="status">
          Изменение только для сравнения. В каталоге выбран диапазон {spanLabel(filter)}.
        </p>
      )}
    </>
  )
}

export function KeyWarning({ piece, comparison }: { piece?: Keys; comparison: Comparison }) {
  if (!piece || comparison.expanded) return null
  const problem = mismatch(piece, comparison.instrument)
  if (!problem) return null
  return (
    <div className="key-warning" role="status">
      <TriangleAlert size={16} />{' '}
      <span>
        На клавиатуре {spanLabel(comparison.instrument)} не помещается весь диапазон. {problem}.
      </span>
    </div>
  )
}

export function Editions({
  score,
  choose,
  comparison,
}: {
  score: Score
  choose: (id: string) => void
  comparison: Comparison
}) {
  const { expanded, show, instrument } = comparison
  const versions = score.arrangements
  if (!versions) return null
  const scale = scaleFor(
    instrument,
    versions.map((a) => a.keyboard),
  )
  const transposed = new Set(versions.map((a) => a.tonality).filter(Boolean)).size > 1
  const paid = versions.some((a) => a.price > 0)
  const fullPair =
    versions.length === 2 && versions.every((a) => !a.excerpt) && themeVersions(score).length === 2
  const credit = (a: (typeof versions)[number]) =>
    editionCredit(a) || (a.original ? 'Основная версия' : 'Аранжировка')
  return (
    <div
      className={'level-switch' + (expanded ? ' comparing' : '')}
      role="group"
      aria-label="Сложность аранжировки"
    >
      <header className="version-tools">
        <b>Выберите сложность</b>
        <button type="button" className="link" aria-expanded={expanded} onClick={() => show(!expanded)}>
          {expanded ? 'Свернуть' : 'Сравнить версии'} <ChevronDown size={16} />
        </button>
      </header>
      {expanded && <ComparePicker comparison={comparison} />}
      <div className="versions" aria-live="polite">
        {versions.map((a) => (
          <button
            type="button"
            key={a.id}
            ref={a.id === score.id ? comparison.selected : undefined}
            aria-pressed={a.id === score.id}
            aria-label={levels[a.level]}
            aria-describedby={
              expanded || fullPair || a.excerpt || (transposed && a.tonality) ? 'version-' + a.id : undefined
            }
            title={a.tonality ? credit(a) + ' · ' + keyName(a.tonality) : credit(a)}
            onClick={() => {
              if (a.id !== score.id) choose(a.id)
            }}
          >
            <Difficulty level={a.level} />
            {!expanded && (fullPair || a.excerpt || (transposed && a.tonality)) && (
              <span id={'version-' + a.id}>
                {transposed && a.tonality && <small>{symbol(a.tonality)}</small>}
                {a.excerpt && <small>Фрагмент</small>}
                {fullPair && <small>{a.original ? 'Оригинал' : 'Учебная'} · целиком</small>}
              </span>
            )}
            {paid && <small>{a.price ? price(a.price) : 'Бесплатно'}</small>}
            {expanded && (
              <span className="version-details" id={'version-' + a.id}>
                <span className="version-time">
                  {a.pages} стр. · {clock(a.durationMs)}
                </span>
                {a.tonality && (
                  <span>
                    {keyName(a.tonality)} · {symbol(a.tonality)}
                  </span>
                )}
                <span>{credit(a)}</span>
                <RangeInfo instrument={instrument} piece={a.keyboard} scale={scale} />
              </span>
            )}
          </button>
        ))}
      </div>
      {expanded ? (
        <p className="range-hint">
          Цветом отмечен диапазон MIDI. Оранжевый участок выходит за пределы клавиатуры. C4 — до первой
          октавы.
        </p>
      ) : (
        <p aria-live="polite">{credit(versions.find((a) => a.id === score.id)!)}</p>
      )}
      {paid && <small>Права на каждую аранжировку приобретаются отдельно.</small>}
    </div>
  )
}

export function RangeButton({ piece, comparison }: { piece: Keys; comparison: Comparison }) {
  const { expanded, show, instrument } = comparison
  return (
    <button
      type="button"
      aria-expanded={expanded}
      className={'link check-keys' + (mismatch(piece, instrument) ? ' needs-keys' : '')}
      aria-label={'Проверить диапазон · ' + spanLabel(piece)}
      onClick={() => show(!expanded)}
    >
      <Piano size={16} /> {spanLabel(piece)} <ChevronDown size={14} />
    </button>
  )
}

export function SingleRange({ piece, comparison }: { piece: Keys; comparison: Comparison }) {
  const { instrument, expanded } = comparison
  if (!expanded) return null
  return (
    <div className="solo-range">
      <ComparePicker comparison={comparison} />
      <div aria-live="polite">
        <RangeInfo instrument={instrument} piece={piece} scale={scaleFor(instrument, [piece])} />
      </div>
      <p className="range-hint">Диапазон по MIDI. Сверьте крайние ноты клавиатуры. C4 — до первой октавы.</p>
    </div>
  )
}
