import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { Score } from './shared'

export function Share({ s }: { s: Score }) {
  if (s.state !== 'published') return null
  return <ShareLink url={new URL('/?score=' + encodeURIComponent(s.id), location.origin).href} />
}

const labels = {
  score: ['Скопировать ссылку', 'Ссылка скопирована', 'Ссылка на пьесу'],
  exercise: ['Скопировать упражнение', 'Ссылка на упражнение скопирована', 'Ссылка на упражнение'],
  lesson: ['Скопировать план урока', 'Ссылка на план скопирована', 'Ссылка на план урока'],
}

export function ShareLink({ url, kind = 'score' }: { url: string; kind?: keyof typeof labels }) {
  const [copyLabel, copiedLabel, fieldLabel] = labels[kind]
  const manual = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<'ready' | 'copied' | 'manual'>('ready')
  useEffect(() => {
    if (status === 'manual') manual.current?.select()
    if (status !== 'copied') return
    const id = setTimeout(() => setStatus('ready'), 2800)
    return () => clearTimeout(id)
  }, [status])
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setStatus('copied')
    } catch {
      setStatus('manual')
    }
  }
  return (
    <div className="share">
      <button type="button" className="link" onClick={copy} aria-live="polite">
        {status === 'copied' ? (
          <>
            <Check /> {copiedLabel}
          </>
        ) : (
          <>
            <Copy /> {copyLabel}
          </>
        )}
      </button>
      {status === 'manual' && (
        <input
          readOnly
          inputMode="none"
          aria-label={fieldLabel}
          value={url}
          onFocus={(e) => e.target.select()}
          ref={manual}
        />
      )}
    </div>
  )
}
