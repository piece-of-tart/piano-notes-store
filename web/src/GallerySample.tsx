import { useEffect, useRef, useState } from 'react'
import { Cover, mediaUrl, type Score } from './shared'
import './gallerySample.css'

// Only the selected, unowned edition mounts this component. Keep its image
// through pauses, but never carry it across cards or a change of access.
export function GallerySample({ score, playing }: { score: Score; playing: boolean }) {
  const frame = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  const [sample, setSample] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')

  useEffect(() => {
    if (!playing || !frame.current || !window.IntersectionObserver) return
    let inView = false
    const listeners = new AbortController()
    const update = () => {
      if (listeners.signal.aborted) return
      // The edition dialog already displays this sample at reading size.
      const dialog = document.querySelector('dialog[open]')
      dialog?.addEventListener('close', update, { once: true, signal: listeners.signal })
      const show = inView && !document.hidden && !dialog
      setVisible(show)
      if (show) setSample((state) => (state === 'idle' ? 'loading' : state))
    }
    const observer = new IntersectionObserver((entries) => {
      inView = entries[entries.length - 1].isIntersecting
      update()
    })
    observer.observe(frame.current)
    document.addEventListener('visibilitychange', update, { signal: listeners.signal })
    return () => {
      observer.disconnect()
      listeners.abort()
    }
  }, [playing])

  return (
    <span ref={frame} className="gallery-sample" aria-hidden="true">
      <Cover n={score.cover} />
      {(sample === 'loading' || sample === 'ready') && (
        <span className="gallery-leaf" data-visible={playing && visible && sample === 'ready'}>
          <img
            src={mediaUrl(score, 'preview.png')}
            alt=""
            decoding="async"
            fetchPriority="low"
            onLoad={() => setSample('ready')}
            onError={() => setSample('failed')}
          />
        </span>
      )}
    </span>
  )
}
