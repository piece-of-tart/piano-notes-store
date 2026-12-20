import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'
import { phraseLayout, composePhrase, type Phrase, type PhraseLayout } from './phrases'

interface PageProps {
  pdf: PDFDocumentProxy
  page: number
  shown: number
  setShown: (page: number) => void
  zoom: number
  fitWidth?: boolean
  phrase?: Phrase
  marker?: (layout: PhraseLayout) => ReactNode
  turn: (delta: number) => void
  setError: (failed: boolean) => void
}

export function PageCanvas({
  pdf,
  page,
  shown,
  setShown,
  zoom,
  fitWidth,
  turn,
  setError,
  phrase,
  marker,
}: PageProps) {
  const holder = useRef<HTMLDivElement>(null)
  const start = useRef<Pick<Touch, 'clientX' | 'clientY'> | undefined>(undefined)
  const visiblePage = useRef(0)
  // Keep the relative reading position across a rotation, including an
  // intermediate portrait layout where the entire page is visible.
  const place = useRef({ height: 0, progress: 0 })
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [detail, setDetail] = useState<{
    frame: { width: number; height: number }
    layout: PhraseLayout
    phrase: Phrase
  }>()
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect))
    observer.observe(holder.current!)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const box = holder.current!
    const { width, height } = size
    if (width <= 0 || height <= 0) return
    let active = true
    let sheet: PDFPageProxy | undefined
    let task: RenderTask | undefined
    async function paint() {
      sheet = await pdf.getPage(page)
      if (!active) return
      const base = sheet.getViewport({ scale: 1 })
      const layout = phrase && phraseLayout(phrase, height >= width * 0.8)
      const wide = layout ? (base.width * layout.source.width) / 1000 : base.width
      const high = layout ? (base.height * layout.source.height) / 1414 : base.height
      const outputWidth = layout ? (base.width * layout.width) / 1000 : wide
      const outputHeight = layout ? (base.height * layout.height) / 1414 : high
      const baseScale = fitWidth ? width / outputWidth : Math.min(width / outputWidth, height / outputHeight)
      const scale = baseScale * (phrase ? 1 : zoom / 100)
      // Supersample fine staff lines, with a bound on canvas memory at high zoom.
      const pixels = Math.min(
        Math.max(scale * Math.max(2, window.devicePixelRatio), phrase ? 2000 / base.width : 0),
        4096 / Math.max(wide, high, outputWidth, outputHeight),
        Math.sqrt(6_000_000 / Math.max(wide * high, outputWidth * outputHeight)),
      )
      // Rasterise the printed system directly at display resolution. Magnifying
      // the previous full-page bitmap makes staff lines blurry on phones.
      const viewport = sheet.getViewport({
        scale: pixels,
        offsetX: layout ? (-base.width * layout.source.left * pixels) / 1000 : 0,
        offsetY: layout ? (-base.height * layout.source.top * pixels) / 1414 : 0,
      })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(wide * pixels)
      canvas.height = Math.ceil(high * pixels)
      task = sheet.render({ canvas, viewport })
      await task.promise
      if (!active) return
      const visible = phrase && layout ? composePhrase(canvas, layout, phrase) : canvas
      const frame = { width: Math.floor(outputWidth * scale), height: Math.floor(outputHeight * scale) }
      visible.style.width = frame.width + 'px'
      visible.style.height = frame.height + 'px'
      visible.setAttribute('role', 'img')
      visible.setAttribute(
        'aria-label',
        phrase
          ? 'Такты ' + phrase.cue.label + ' · страница ' + page
          : 'Страница ' + page + ' из ' + pdf.numPages,
      )
      // Only replace the visible sheet when the next one has finished painting.
      const samePage = visiblePage.current === page
      const left = samePage ? box.scrollLeft / box.scrollWidth : 0
      const top = samePage ? box.scrollTop / box.scrollHeight : 0
      if (!samePage) place.current.progress = 0
      box.replaceChildren(visible)
      place.current.height = fitWidth ? box.clientHeight : 0
      const y = fitWidth
        ? place.current.progress * (box.scrollHeight - box.clientHeight)
        : top * box.scrollHeight
      box.scrollTo(left * box.scrollWidth, y)
      visiblePage.current = page
      setDetail(layout && phrase ? { frame, layout, phrase } : undefined)
      setShown(page)
    }
    void paint().catch(() => {
      if (active) setError(true)
    })
    return () => {
      active = false
      task?.cancel()
      sheet?.cleanup()
    }
  }, [pdf, page, zoom, fitWidth, size, setError, setShown, phrase])

  return (
    <>
      <div
        className="reader-canvas"
        ref={holder}
        tabIndex={0}
        aria-label="Страница нот"
        role="group"
        aria-busy={shown !== page}
        data-fit={zoom === 100}
        onScroll={(event) => {
          const box = event.currentTarget
          const range = box.scrollHeight - box.clientHeight
          // A resize can clamp the old canvas's scrollTop before the new
          // render finishes. Only use scrolls on the painted viewport.
          if (fitWidth && range > 0 && box.clientHeight === place.current.height) {
            place.current.progress = Math.max(0, Math.min(1, box.scrollTop / range))
          }
        }}
        onTouchStart={(e) => {
          start.current = zoom === 100 && e.touches.length === 1 ? e.touches[0] : undefined
        }}
        onTouchEnd={(e) => {
          const first = start.current
          start.current = undefined
          if (!first || e.touches.length) return
          const dx = first.clientX - e.changedTouches[0].clientX
          const dy = first.clientY - e.changedTouches[0].clientY
          if (Math.abs(dx) > Math.max(48, 2 * Math.abs(dy))) turn(Math.sign(dx))
        }}
      />
      {phrase && detail?.phrase === phrase && (
        <div className="phrase-overlay" style={detail.frame}>
          {marker?.(detail.layout)}
        </div>
      )}
      {shown !== page && (
        <span className="reader-pending" role="status">
          Открываем страницу…
        </span>
      )}
    </>
  )
}
