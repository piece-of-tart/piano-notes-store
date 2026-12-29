import type { Page } from '@playwright/test'

declare global {
  interface Window {
    pianoPeak(): number
  }
}

// Install before navigation. Observe the signal after the peak ceiling in
// Chromium, without replacing playback, duplicating the sound or using a mic.
export async function instrument(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const meters: AnalyserNode[] = []
    const frames = new Float32Array(4096)
    Object.assign(window, {
      AudioContext: class extends AudioContext {
        override createWaveShaper() {
          const output = super.createWaveShaper()
          const meter = this.createAnalyser()
          meter.fftSize = frames.length
          output.connect(meter)
          meters.push(meter)
          return output
        }
      },
      pianoPeak() {
        let peak = 0
        for (const meter of meters) {
          if (meter.context.state !== 'running') continue
          meter.getFloatTimeDomainData(frames)
          for (const sample of frames) peak = Math.max(peak, Math.abs(sample))
        }
        return peak
      },
    })
  })
}

// The measurement window covers the last ~90 ms at the usual sample rates.
// Use expect.poll around peak() for audio changes, including silence on pause.
export async function peak(page: Page): Promise<number> {
  return page.evaluate(() => window.pianoPeak())
}
