import { useEffect, useState } from 'react'
import { api, type Schema } from '../shared'

// Only advertise selections available in the current storefront.
export function CatalogIntro({ go, latest }: { go: (path: string) => void; latest: boolean }) {
  const [free, setFree] = useState(false)
  const [variants, setVariants] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    function probe(query: string, show: (found: boolean) => void) {
      void api<Schema['Catalog']>('/scores?' + query + '&limit=1', { signal })
        .then((result) => {
          if (!signal.aborted) show(result.total > 0)
        })
        .catch(() => {
          /* The ordinary catalog stays usable without these shortcuts. */
        })
    }
    probe('maxPrice=0', setFree)
    probe('arranged=true', setVariants)
    return () => controller.abort()
  }, [])
  function shortcut(path: string, title: string, compact?: string) {
    return (
      <a
        className="link"
        aria-label={title}
        aria-current={path === '/?sort=new' && latest ? 'page' : undefined}
        href={path}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
          event.preventDefault()
          go(path)
        }}
      >
        {compact ? (
          <>
            <span className="full-label">{title}</span>
            <span className="short-label">{compact}</span>
          </>
        ) : (
          title
        )}
      </a>
    )
  }
  if (!free && !variants) return <p>Слушайте фрагменты и выбирайте ноты в PDF и MIDI</p>
  return (
    <p className="catalog-shortcuts">
      {free && shortcut('/?maxPrice=0', 'Бесплатная классика', 'Бесплатно')}
      {variants && shortcut('/?arranged=true', 'Пьесы по уровням', 'По уровням')}
      {shortcut('/?sort=new', 'Новинки')}
    </p>
  )
}
