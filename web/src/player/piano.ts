import type { Note } from './track'
import { SampleBank } from './bank'

// All times exposed to the transport use milliseconds on the audio clock.
export interface Instrument {
  readonly now: number
  resume(): Promise<void>
  prepare?(
    notes: Note[],
    cursor: number,
    position: number,
    horizon: number,
    signal: AbortSignal,
  ): Promise<void> | undefined
  strike(note: Note, start: number, release: number, cutoff: number, passStart?: number): void
  setVolume(volume: number): void
  silence(): void
  close(): void
}

// A short stereo room response. Separate early reflections provide width,
// then a diffuse tail loses high frequencies faster than low frequencies.
// Keep the dry attack intact and identical across seeks and replays.
function chamber(ctx: BaseAudioContext) {
  const rate = ctx.sampleRate
  const impulse = ctx.createBuffer(2, Math.ceil(rate * 1.8), rate)
  let seed = 43
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel)
    let diffuse = 0
    for (let i = Math.floor(0.026 * rate); i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const t = i / rate - 0.026
      const noise = seed / 2147483648 - 1
      diffuse += (noise - diffuse) * 0.42
      data[i] = (diffuse * Math.exp(-4.3 * t) + 0.25 * noise * Math.exp(-8 * t)) * Math.min(1, t / 0.035)
    }
    let energy = 0
    for (const x of data) energy += x * x
    const scale = 0.13 / Math.sqrt(energy)
    for (let i = 0; i < data.length; i++) data[i] *= scale
    data[Math.round(rate * (channel ? 0.017 : 0.013))] = 0.095
    data[Math.round(rate * (channel ? 0.023 : 0.031))] = -0.07
    data[Math.round(rate * (channel ? 0.041 : 0.037))] += 0.045
  }
  return impulse
}

export function damperTime(key: number) {
  // Bass strings take longer to mute. The top register has no dampers.
  return key >= 90 ? 1.5 : Math.max(0.34, 0.94 - (key - 21) * 0.009)
}

export function touch(velocity: number) {
  return (velocity / 83) ** 1.45
}

// A compressor can still pass a short hammer transient on very loud chords.
// The curve is linear below 0.75. Its input has 12 dB of extra headroom.
export function peakCurve() {
  const curve = new Float32Array(8193)
  for (let i = 0; i < curve.length; i++) {
    const x = 4 * (i / 4096 - 1)
    const excess = Math.abs(x) - 0.75
    curve[i] = excess <= 0 ? x : Math.sign(x) * (0.75 + 0.2 * Math.tanh(excess / 0.2))
  }
  return curve
}

export class Piano implements Instrument {
  private readonly context = new AudioContext()
  private readonly bank = new SampleBank(this.context)
  private readonly master = this.context.createGain()
  private readonly impulse = chamber(this.context)
  private readonly voices = new Set<AudioBufferSourceNode>()
  private readonly buses = new Map<number, { input: GainNode; output: GainNode }>()

  constructor() {
    this.master.gain.value = 0
    const compressor = this.context.createDynamicsCompressor()
    compressor.threshold.value = -9
    compressor.ratio.value = 6
    compressor.knee.value = 9
    compressor.attack.value = 0.004
    compressor.release.value = 0.24
    const pad = this.context.createGain()
    pad.gain.value = 0.25
    const ceiling = this.context.createWaveShaper()
    ceiling.curve = peakCurve()
    this.master.connect(compressor).connect(pad).connect(ceiling).connect(this.context.destination)
  }

  get now() {
    return this.context.currentTime * 1000
  }

  resume() {
    return this.context.resume()
  }

  prepare: Instrument['prepare'] = (...args) => this.bank.prepare(...args)

  setVolume(volume: number) {
    this.master.gain.setTargetAtTime(volume, this.context.currentTime, 0.008)
  }

  // Route the wet and dry signal through the same gate. A new play or seek
  // gets a fresh room, so a previous chord can't leak into the next score.
  private open(cutoff: number, repeating: boolean) {
    const ctx = this.context
    // At a loop boundary the next pass is already queued. Gate each room
    // independently so that its reverb and held keys end precisely at B.
    const active = this.buses.get(cutoff)
    if (active) return active
    for (const [end, bus] of this.buses) {
      if (end > ctx.currentTime) continue
      bus.input.disconnect()
      bus.output.disconnect()
      this.buses.delete(end)
    }
    const input = ctx.createGain()
    const output = ctx.createGain()
    const room = ctx.createConvolver()
    room.normalize = false
    room.buffer = this.impulse
    const highpass = ctx.createBiquadFilter()
    highpass.type = 'highpass'
    highpass.frequency.value = 135
    input.connect(highpass).connect(room).connect(output)
    input.connect(output).connect(this.master)
    const fade = Math.min(repeating ? 0.012 : 0.42, (cutoff - ctx.currentTime) * 0.3)
    output.gain.setValueAtTime(1, cutoff - fade)
    output.gain.linearRampToValueAtTime(0, cutoff)
    const bus = { input, output }
    this.buses.set(cutoff, bus)
    return bus
  }

  strike(note: Note, start: number, release: number, cutoff: number, passStart?: number) {
    const ctx = this.context
    const { buffer, rate, trim } = this.bank.get(note)
    const when = Math.max(ctx.currentTime, start / 1000, (passStart ?? 0) / 1000)
    const offset = (when - start / 1000) * rate
    if (offset >= buffer.duration || when >= release / 1000) return
    const bus = this.open(cutoff / 1000, passStart !== undefined)

    if (this.voices.size >= 96) {
      const oldest = this.voices.values().next().value!
      oldest.stop()
      this.voices.delete(oldest)
    }
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    source.buffer = buffer
    source.playbackRate.value = rate
    source.connect(gain).connect(bus.input)

    const level = trim * touch(note.velocity)
    const up = release / 1000
    const tail = damperTime(note.key)
    const end = Math.min(cutoff / 1000, up + tail)
    gain.gain.setValueAtTime(0, when)
    gain.gain.linearRampToValueAtTime(level, Math.min(when + (offset > 0.01 ? 0.012 : 0.002), up))
    gain.gain.setTargetAtTime(0, up, tail / (note.key >= 90 ? 4 : 7))
    this.voices.add(source)
    source.onended = () => this.voices.delete(source)
    source.start(when, offset)
    source.stop(end)
  }

  silence() {
    if (!this.buses.size) return
    const now = this.context.currentTime
    for (const { input, output } of this.buses.values()) {
      const volume = output.gain.value
      output.gain.cancelScheduledValues(now)
      output.gain.setValueAtTime(volume, now)
      output.gain.linearRampToValueAtTime(0, now + 0.012)
      setTimeout(() => {
        input.disconnect()
        output.disconnect()
      }, 40)
    }
    this.buses.clear()
    for (const voice of this.voices) voice.stop(now + 0.012)
    this.voices.clear()
  }

  close() {
    this.silence()
    void this.context.close()
  }
}
