import { ChevronLeft, ChevronRight } from 'lucide-react'

export function Loading({ error, refresh }: { error?: string; refresh: () => void }) {
  return error ? (
    <p className="error" role="alert">
      {error}{' '}
      <button type="button" className="link" onClick={refresh}>
        Повторить
      </button>
    </p>
  ) : (
    <p className="muted" role="status">
      Загружаем…
    </p>
  )
}

export function Pages({
  page,
  size,
  total,
  change,
}: {
  page: number
  size: number
  total: number
  change: (page: number) => void
}) {
  if (total <= size && page === 1) return null
  return (
    <div className="ed-row ed-pages">
      <button className="secondary" type="button" disabled={page === 1} onClick={() => change(page - 1)}>
        <ChevronLeft aria-hidden /> Назад
      </button>
      {page} / {Math.max(page, Math.ceil(total / size))}
      <button
        className="secondary"
        type="button"
        disabled={page * size >= total}
        onClick={() => change(page + 1)}
      >
        Далее <ChevronRight aria-hidden />
      </button>
    </div>
  )
}
