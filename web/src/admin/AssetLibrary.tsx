import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ImagePlus, RefreshCw, Trash2, Upload } from 'lucide-react'
import { Modal } from '../shared/Modal'
import { AssetDetails } from './AssetDetails'
import { AssetUpload } from './AssetUpload'
import { Loading, Pages } from './Controls'
import { useResource, useSearch } from '../shared/useResource'
import { kinds, statuses, processing, type Asset, type AssetPage, type Kind } from './media'

const hasWork = (result: AssetPage) => result.items.some(processing)
const pageSize = 24
type Props = {
  pick?: (asset: Asset) => void
  preferred?: Kind
  coversOnly?: boolean
}

export function AssetLibrary({ pick, preferred, coversOnly }: Props) {
  const [kind, setKind] = useState<Kind | ''>(preferred ?? '')
  const [status, setStatus] = useState(pick ? 'ready' : '')
  const [deleted, setDeleted] = useState(false)
  const [page, setPage] = useState(1)
  const [detail, setDetail] = useState<number>()
  const [upload, setUpload] = useState(false)
  const { query, setQuery, value } = useSearch()
  const params = new URLSearchParams({ limit: String(pageSize), offset: String((page - 1) * pageSize) })
  if (kind) params.set('kind', kind)
  if (value) params.set('q', value)
  if (status) params.set('status', status)
  if (deleted) params.set('deleted', 'true')
  const { data, error, refresh } = useResource<AssetPage>(
    detail || upload ? '' : '/assets?' + params,
    hasWork,
  )
  if (upload)
    return (
      <AssetUpload
        kind={kind || preferred}
        locked={coversOnly}
        cancel={() => setUpload(false)}
        uploaded={(item) => {
          setUpload(false)
          setDetail(item.id)
        }}
      />
    )
  if (detail)
    return (
      <AssetDetails
        id={detail}
        pick={pick}
        back={() => {
          setDetail(undefined)
          refresh()
        }}
      />
    )
  return (
    <section className="ed-stack">
      <div className="ed-row ed-between">
        <h2>{pick ? 'Выбор изображения' : deleted ? 'Корзина' : 'Медиатека'}</h2>
        <div className="ed-row">
          {!pick && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setDeleted(!deleted)
                setPage(1)
                setStatus('')
              }}
            >
              <Trash2 /> {deleted ? 'К изображениям' : 'Корзина'}
            </button>
          )}
          {!deleted && (
            <button type="button" className="primary" onClick={() => setUpload(true)}>
              <Upload /> Загрузить изображение
            </button>
          )}
        </div>
      </div>
      <div className="ed-row ed-search">
        <input
          type="search"
          className="field"
          value={query}
          aria-label="Поиск изображений"
          maxLength={160}
          placeholder="Название или описание"
          onChange={(e) => {
            setPage(1)
            setQuery(e.target.value)
          }}
        />
        {!coversOnly && (
          <select
            className="field"
            aria-label="Тип изображения"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as Kind | '')
              setPage(1)
            }}
          >
            <option value="">Все типы</option>
            {Object.entries(kinds).map(([v, label]) => (
              <option value={v} key={v}>
                {label}
              </option>
            ))}
          </select>
        )}
        {!pick && (
          <select
            className="field"
            aria-label="Статус обработки"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value)
              setPage(1)
            }}
          >
            <option value="">Все статусы</option>
            {Object.entries(statuses).map(([v, label]) => (
              <option value={v} key={v}>
                {label}
              </option>
            ))}
          </select>
        )}
        <button type="button" className="icon" aria-label="Обновить список" onClick={refresh}>
          <RefreshCw />
        </button>
      </div>
      {!data ? (
        <Loading error={error} refresh={refresh} />
      ) : (
        <>
          {!data.items.length && <p className="muted">Изображений нет. Попробуйте изменить фильтры.</p>}
          <div className="ed-images">
            {data.items.map((a) => (
              <button
                type="button"
                key={a.id}
                onClick={() => setDetail(a.id)}
                className="ed-tile"
                aria-label={a.name}
              >
                {a.status === 'ready' && !a.deletedAt ? (
                  <img loading="lazy" src={'/media/images/' + a.id + '/thumbnail'} alt={a.alt} />
                ) : (
                  <span className="ed-placeholder">{a.deletedAt ? 'В корзине' : statuses[a.status]}</span>
                )}
                <strong>{a.name}</strong>
                <span className="muted">
                  {kinds[a.kind]} · {a.width ? a.width + ' × ' + a.height : statuses[a.status]}
                </span>
              </button>
            ))}
          </div>
          <Pages page={page} size={pageSize} total={data.total} change={setPage} />
        </>
      )}
    </section>
  )
}

export function ImageField({
  id,
  preferred,
  coversOnly,
  change,
}: {
  id: number
  preferred: Kind
  coversOnly?: boolean
  change: (item: Asset) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="ed-row ed-image-field">
      {id > 0 && <img src={'/media/images/' + id + '/small'} alt={'Изображение № ' + id} />}
      <button className="secondary" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <ImagePlus /> {id ? 'Заменить изображение' : 'Выбрать изображение'}
      </button>
      {open &&
        createPortal(
          <Modal wide title="Выбор изображения" close={() => setOpen(false)}>
            <div className="editorial ed-picker" onSubmit={(e) => e.stopPropagation()}>
              <AssetLibrary
                preferred={preferred}
                coversOnly={coversOnly}
                pick={(asset) => {
                  change(asset)
                  setOpen(false)
                }}
              />
            </div>
          </Modal>,
          document.body,
        )}
    </div>
  )
}
