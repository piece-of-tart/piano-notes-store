import { createRoot } from 'react-dom/client'
import { api } from './shared'
import { bannerImage } from './shared/editorial'
import { entries, installContent, type Content } from './app/content'
import '@fontsource-variable/manrope'
import '@fontsource/lora/latin-500.css'
import '@fontsource/lora/cyrillic-500.css'
import '@fontsource/lora/latin-600.css'
import '@fontsource/lora/cyrillic-600.css'
import './styles.css'
import './design.css'
import './discovery.css'
import './edition.css'

const root = createRoot(document.getElementById('root')!)

// A page and its lazy-loaded views share one published snapshot. Load the
// application only after resolving it, so indexes are built consistently.
async function start(withContent = true) {
  root.render(
    <p className="empty" role="status">
      Открываем Pianoforma…
    </p>,
  )
  try {
    if (withContent) {
      const content = await api<Content>('/editorial', {
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      })
      installContent(content)
      for (const slot of ['gallery', 'landscape'] as const) {
        const image = bannerImage(entries, slot)
        if (image)
          document.documentElement.style.setProperty('--' + slot, 'url(/media/images/' + image + '/large)')
      }
    }
  } catch {
    root.render(
      <div className="empty" role="alert">
        <p>Не удалось загрузить материалы редакции.</p>
        <button type="button" className="primary" onClick={() => start()}>
          Повторить
        </button>
        <button type="button" className="secondary" onClick={() => start(false)}>
          Открыть без материалов
        </button>
      </div>,
    )
    return
  }
  try {
    const { App } = await import('./app/App')
    root.render(<App />)
  } catch {
    root.render(
      <div className="empty" role="alert">
        <p>Не удалось открыть приложение.</p>
        <button type="button" className="primary" onClick={() => location.reload()}>
          Обновить страницу
        </button>
      </div>,
    )
  }
}
void start()
