import { useEditorialPost } from './useEditorialPost'
import { useState, type FormEvent } from 'react'
import { ArrowLeft, RefreshCw, Trash2, Undo2 } from 'lucide-react'
import { Loading } from './Controls'
import { fileSize, kinds, statuses, processing, type Asset } from './media'
import { useResource } from '../shared/useResource'

type Props = {
  id: number
  back: () => void
  pick?: (asset: Asset) => void
}

export function AssetDetails({ id, back, pick }: Props) {
  const post = useEditorialPost()
  const path = '/assets/' + id
  const { data: asset, error, refresh } = useResource<Asset>(path, processing)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [notice, setNotice] = useState('')
  async function change(
    action: 'edit' | 'delete' | 'restore' | 'retry',
    metadata?: { name: string; alt: string },
  ) {
    setBusy(true)
    setProblem('')
    setNotice('')
    try {
      await post<Asset>(path + '/' + action, metadata)
      if (action === 'delete' || action === 'restore') return back()
      if (metadata) setNotice('Описание сохранено.')
      refresh()
    } catch (e) {
      setProblem((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const body = new FormData(e.currentTarget)
    void change('edit', { name: String(body.get('name')).trim(), alt: String(body.get('alt')).trim() })
  }

  return (
    <section className="ed-stack ed-panel">
      <button type="button" className="link" disabled={busy} onClick={back}>
        <ArrowLeft /> К изображениям
      </button>
      {!asset ? (
        <Loading error={error} refresh={refresh} />
      ) : (
        <>
          <h2>{asset.name}</h2>
          <div className="ed-detail">
            <div className="ed-stack">
              {asset.status === 'ready' && !asset.deletedAt && (
                <img className="ed-full" src={'/media/images/' + id + '/medium'} alt={asset.alt} />
              )}
              <p className="muted">
                {kinds[asset.kind]} № {asset.id} · {new Date(asset.createdAt).toLocaleDateString('ru-RU')}
                {asset.width > 0 && ' · ' + asset.width + ' × ' + asset.height} · {fileSize(asset.size)}
              </p>
              <p role="status">{asset.deletedAt ? 'В корзине' : statuses[asset.status]}</p>
              {asset.error && (
                <p role="alert" className="error">
                  {asset.error}
                </p>
              )}
              {asset.deletedAt ? (
                <button type="button" className="primary" disabled={busy} onClick={() => change('restore')}>
                  <Undo2 /> Восстановить
                </button>
              ) : asset.status === 'failed' ? (
                <button type="button" className="secondary" disabled={busy} onClick={() => change('retry')}>
                  <RefreshCw /> Повторить обработку
                </button>
              ) : (
                asset.status === 'ready' && (
                  <>
                    {pick && (
                      <button type="button" className="primary" onClick={() => pick(asset)}>
                        Выбрать изображение
                      </button>
                    )}
                    <div className="ed-row">
                      {asset.variants.map((v) => (
                        <a className="link" key={v.name} href={v.url} target="_blank" rel="noreferrer">
                          {v.width} × {v.height} · {fileSize(v.size)}
                        </a>
                      ))}
                    </div>
                  </>
                )
              )}
            </div>
            {!asset.deletedAt && !pick && (
              <form className="ed-stack" onSubmit={save}>
                <label>
                  Название изображения
                  <input className="field" name="name" required maxLength={160} defaultValue={asset.name} />
                </label>
                <label>
                  Альтернативный текст
                  <textarea className="field" name="alt" rows={3} maxLength={500} defaultValue={asset.alt} />
                </label>
                <button type="submit" className="primary" disabled={busy}>
                  Сохранить описание
                </button>
                {notice && <p role="status">{notice}</p>}
              </form>
            )}
          </div>
          {!pick && !asset.deletedAt && (
            <>
              <h3>Где используется · {asset.uses.length}</h3>
              {!!asset.uses.length && (
                <p className="muted">
                  Чтобы заменить изображение, откройте нужную публикацию и выберите новое.
                </p>
              )}
              {asset.uses.map((use) => (
                <a key={use.type + use.id} className="link" href={use.url}>
                  {use.name}
                </a>
              ))}
              {id > 36 &&
                !asset.uses.length &&
                asset.status !== 'processing' &&
                (deleting ? (
                  <div className="ed-row">
                    <p>Переместить в корзину? {id >= 1000 && 'Восстановление возможно в течение 30 дней.'}</p>
                    <button className="secondary" disabled={busy} onClick={() => change('delete')}>
                      Переместить
                    </button>
                    <button className="link" disabled={busy} onClick={() => setDeleting(false)}>
                      Отмена
                    </button>
                  </div>
                ) : (
                  <button className="link ed-delete" disabled={busy} onClick={() => setDeleting(true)}>
                    <Trash2 /> В корзину
                  </button>
                ))}
            </>
          )}
          {problem && (
            <p className="error" role="alert">
              {problem}
            </p>
          )}
        </>
      )}
    </section>
  )
}
