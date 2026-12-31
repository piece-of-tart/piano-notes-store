import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { Cover, type Schema } from '../shared'
import { useResource } from '../shared/useResource'

export function CoverPicker({ value, change }: { value?: number; change: (id: number) => void }) {
  const { data, error, refresh } = useResource<Schema['Asset'][]>('/assets/covers')
  useEffect(() => {
    if (!value && data?.length) change(data[0].id)
  }, [value, data, change])
  const [search, setSearch] = useState('')
  const term = search.trim().toLowerCase()
  const choices = data?.filter((a) =>
    [a.name, a.alt, String(a.id)].some((v) => v.toLowerCase().includes(term)),
  )
  const selected = data?.find((a) => a.id === value)
  return (
    <fieldset className="studio-covers">
      <legend>Обложка</legend>
      {value && (
        <div className="studio-cover-preview">
          <Cover n={value} />
        </div>
      )}
      {selected && <p className="muted">{selected.name}</p>}
      {error ? (
        <p role="alert" className="error">
          {error}{' '}
          <button type="button" className="link" onClick={refresh}>
            Повторить
          </button>
        </p>
      ) : choices ? (
        <>
          <input
            className="field"
            type="search"
            aria-label="Поиск обложки"
            placeholder="Поиск обложки"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault()
            }}
          />
          {!choices.length && <p className="muted">Обложки не найдены.</p>}
          <div className="studio-choices">
            {choices.map((a) => (
              <label key={a.id} className={value === a.id ? 'studio-chosen' : ''} title={a.name}>
                <input
                  type="radio"
                  name="cover"
                  value={a.id}
                  aria-label={'Обложка ' + a.id}
                  checked={value === a.id}
                  onChange={() => change(a.id)}
                />
                <Cover n={a.id} />
                {value === a.id && <Check size={18} aria-hidden />}
              </label>
            ))}
          </div>
        </>
      ) : (
        <p role="status">Загружаем обложки…</p>
      )}
    </fieldset>
  )
}
