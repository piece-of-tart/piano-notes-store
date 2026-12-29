import { ChevronDown, Music2 } from 'lucide-react'
import { byMode, keyName, modes, symbol, tonic, type Mode } from './keys'
import './tonality.css'

export function TonalityButton({ active, open }: { active: string; open: () => void }) {
  return (
    <button
      className="link tonality-trigger"
      type="button"
      onClick={open}
      aria-haspopup="dialog"
      data-active={!!active}
    >
      <Music2 size={17} aria-hidden="true" />
      Тональность
      <ChevronDown size={16} aria-hidden="true" />
    </button>
  )
}

type Props = {
  active: string
  counts?: Record<string, number>
  loading: boolean
  apply: (choice: string) => void
}

export function TonalityFilter({ active, counts, loading, apply }: Props) {
  function column(mode: Mode) {
    const choices = byMode[mode].filter((key) => !counts || counts[key] || key === active)
    if (!choices.length && !counts?.[mode] && mode !== active) return null
    return (
      <div role="group" aria-label={modes[mode]} data-mode={mode} className="key-column">
        <button type="button" className="key-mode" aria-pressed={active === mode} onClick={() => apply(mode)}>
          {modes[mode]}
          {counts && <small>{counts[mode] ?? 0}</small>}
        </button>
        {choices.map((key) => (
          <button
            type="button"
            key={key}
            aria-pressed={active === key}
            onClick={() => apply(key)}
            aria-label={keyName(key) + ' · ' + key + (counts ? ', найдено ' + (counts[key] ?? 0) : '')}
          >
            <span>{tonic(key)}</span>
            <span className="key-code">{symbol(key)}</span>
            {counts && <small>{counts[key] ?? 0}</small>}
          </button>
        ))}
      </div>
    )
  }
  return (
    <section className="key-picker">
      <h2>Тональность</h2>
      <p>Выберите лад или точную тональность. Справа указано число подходящих пьес.</p>
      {active && (
        <button className="link key-clear" type="button" onClick={() => apply('')}>
          Снять фильтр «{keyName(active)}»
        </button>
      )}
      {loading ? (
        <p role="status">Ищем подходящие пьесы…</p>
      ) : counts && !counts.major && !counts.minor ? (
        <p role="status">
          Среди подходящих нот нет изданий с указанной тональностью. Попробуйте снять другие фильтры.
        </p>
      ) : (
        <div className="key-columns">
          {column('major')}
          {column('minor')}
        </div>
      )}
    </section>
  )
}
