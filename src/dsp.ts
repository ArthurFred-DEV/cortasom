/** Half-open intervals [start, end), always in sample frames. */
export type Region = { start: number; end: number }
export type Segment = Region & { output: number }
export type Settings = { threshold: number; minimumMs: number; marginMs: number }
export type Analysis = {
  length: number
  rate: number
  window: number
  rms: Float32Array
  peaks: Float32Array
  channelPeaks: Float32Array[]
}

export const RATE = 44_100
export const defaults: Settings = { threshold: -36, minimumMs: 500, marginMs: 80 }

/** Cache the loudest channel's RMS in 10 ms windows, independently of the controls. */
export function analyze(channels: Float32Array[], rate: number): Analysis {
  const length = channels[0]?.length
  if (!length || channels.some(c => c.length !== length) || !Number.isInteger(rate) || rate < 100) {
    throw new Error('Amostras ou taxa de áudio inválidas.')
  }
  const window = Math.round(rate / 100)
  const rms = new Float32Array(Math.ceil(length / window))
  const peaks = new Float32Array(rms.length)
  // Reuse the same 10 ms pass to draw each channel independently.
  const channelPeaks = channels.map(() => new Float32Array(rms.length))
  for (const [channel, samples] of channels.entries()) {
    for (let i = 0; i < rms.length; i++) {
      const start = i * window
      const end = Math.min(length, start + window)
      let power = 0
      let peak = 0
      for (let j = start; j < end; j++) {
        const x = samples[j]
        power += x * x
        peak = Math.max(peak, Math.abs(x))
      }
      rms[i] = Math.max(rms[i], Math.sqrt(power / (end - start)))
      channelPeaks[channel][i] = peak
      peaks[i] = Math.max(peaks[i], peak)
    }
  }
  return { rate, length, window, rms, peaks, channelPeaks }
}

export function detect(a: Analysis, settings: Settings): Region[] {
  const limit = 10 ** (settings.threshold / 20)
  const min = Math.round(settings.minimumMs * a.rate / 1000)
  const margin = Math.round(settings.marginMs * a.rate / 1000)
  const cuts: Region[] = []
  let start = -1
  for (let i = 0; i <= a.rms.length; i++) {
    if (a.rms[i] < limit) {
      if (start < 0) start = i * a.window
    } else if (start >= 0) {
      const end = Math.min(i * a.window, a.length)
      if (end - start >= min) {
        // Preserve breathing room next to actual audio only.
        const left = start === 0 ? 0 : start + margin
        const right = end === a.length ? end : end - margin
        if (right > left) cuts.push({ start: left, end: right })
      }
      start = -1
    }
  }
  return cuts
}

export function plan(length: number, cuts: Region[]) {
  const segments: Segment[] = []
  let cursor = 0
  let output = 0
  function keep(end: number) {
    if (end > cursor) {
      segments.push({ start: cursor, end, output })
      output += end - cursor
    }
  }
  for (const cut of cuts) {
    if (cut.start < cursor || cut.end <= cut.start || cut.end > length) {
      throw new Error('Cortes fora de ordem ou da faixa.')
    }
    keep(cut.start)
    cursor = cut.end
  }
  keep(length)
  return { segments, length: output, sourceLength: length }
}

export type Edit = ReturnType<typeof plan>

/** The rightmost segment whose start is at or before a given sample. */
function locate(edit: Edit, frame: number, key: 'start' | 'output') {
  const { segments } = edit
  let lo = 0
  let hi = segments.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (segments[mid][key] <= frame) lo = mid + 1
    else hi = mid
  }
  return segments[lo - 1]
}

/** A source position inside a cut snaps forward to the next splice. */
export function toOutput(edit: Edit, frame: number) {
  const s = locate(edit, frame, 'start')
  return s ? s.output + Math.min(frame, s.end) - s.start : 0
}

export function toSource(edit: Edit, frame: number) {
  if (frame >= edit.length) return edit.sourceLength
  const s = locate(edit, frame, 'output')
  return s ? s.start + frame - s.output : 0
}

/** Render into a caller-owned channel. Taper only newly exposed edges. */
export function splice(source: Float32Array, target: Float32Array, edit: Edit, rate: number) {
  for (const { start, end, output } of edit.segments) {
    const n = end - start
    target.set(source.subarray(start, end), output)
    const fade = Math.min(Math.round(rate * 0.004), Math.floor(n / 2))
    for (let j = 0; j < fade; j++) {
      if (start > 0) target[output + j] *= j / fade
      if (end < source.length) target[output + n - 1 - j] *= j / fade
    }
  }
}
