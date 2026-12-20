import { useEffect, useRef, useState } from 'react'

type Status = 'off' | 'pending' | 'on' | 'hidden' | 'unsupported' | 'denied' | 'lost'

function available() {
  try {
    return typeof navigator.wakeLock?.request === 'function'
  } catch {
    return false
  }
}

// Each request belongs to one visible interval. A late response after
// switching tabs or closing the reader must not keep the screen on.
function keepAwake(report: (status: Status) => void) {
  let generation = 0
  let visible: boolean | undefined
  let lock: WakeLockSentinel | undefined

  function release() {
    ++generation
    const previous = lock
    lock = undefined
    if (previous && !previous.released) void previous.release().catch(() => {})
  }

  function stop() {
    document.removeEventListener('visibilitychange', sync)
    window.removeEventListener('pagehide', hide)
    window.removeEventListener('pageshow', sync)
    release()
  }

  function hide() {
    if (visible === false) return
    visible = false
    release()
    report('hidden')
  }

  function sync() {
    if (document.visibilityState !== 'visible') return hide()
    if (visible) return
    visible = true
    void request()
  }

  async function request() {
    const ticket = generation
    report('pending')
    try {
      const acquired = await navigator.wakeLock.request('screen')
      if (ticket !== generation) {
        if (!acquired.released) await acquired.release()
        return
      }
      lock = acquired
      const lost = () => {
        if (ticket !== generation) return
        if (document.visibilityState !== 'visible') return hide()
        // A system-initiated release (e.g. low battery) is final. No retries
        // on a timer or the next tab switch without another explicit click.
        stop()
        report('lost')
      }
      if (acquired.released) return lost()
      acquired.addEventListener('release', lost, { once: true })
      if (document.visibilityState !== 'visible') return hide()
      report('on')
    } catch {
      if (ticket !== generation) return
      if (document.visibilityState !== 'visible') return hide()
      stop()
      report(available() ? 'denied' : 'unsupported')
    }
  }

  document.addEventListener('visibilitychange', sync)
  window.addEventListener('pagehide', hide)
  window.addEventListener('pageshow', sync)
  sync()
  return stop
}

export function useScreenWake() {
  const [status, report] = useState<Status>(() => (available() ? 'off' : 'unsupported'))
  const stop = useRef<() => void>(undefined)
  useEffect(() => () => stop.current?.(), [])
  function toggle() {
    stop.current?.()
    if (status === 'on' || status === 'pending' || status === 'hidden') {
      stop.current = undefined
      report('off')
    } else stop.current = keepAwake(report)
  }
  return { status, toggle }
}
