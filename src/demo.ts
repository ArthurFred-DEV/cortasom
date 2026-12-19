import { RATE } from './dsp'

/** Original, deterministic five-phrase cue. No samples or network needed. */
export function demo() {
  const buffer = new AudioBuffer({ numberOfChannels: 2, length: RATE * 24, sampleRate: RATE })
  const left = buffer.getChannelData(0)
  const right = buffer.getChannelData(1)
  let seed = 2026
  function noise() {
    seed = Math.imul(1664525, seed) + 1013904223 | 0
    return seed / 2147483648
  }
  for (let i = 0; i < buffer.length; i++) {
    left[i] = 0.0025 * noise()
    right[i] = 0.0025 * noise()
  }

  function note(at: number, midi: number, duration: number, gain: number, pan: number) {
    const omega = Math.PI * 2 * 440 * 2 ** ((midi - 69) / 12)
    const start = Math.round(at * RATE)
    for (let i = start; i < start + duration * RATE && i < buffer.length; i++) {
      const t = (i - start) / RATE
      const phase = t * omega
      const attack = 1 - Math.exp(-t * 220)
      const tail = Math.min(1, (duration - t) * 15)
      const bell = Math.sin(phase) + 0.32 * Math.sin(phase * 2.002)
        + 0.12 * Math.sin(phase * 3.004) * Math.exp(-t * 10)
      const value = gain * attack * Math.exp(-t * 3.7) * tail * bell
      left[i] += value * (1 - pan)
      right[i] += value * (1 + pan)
    }
  }

  const phrases = [
    [0.12, 50, 66, 69, 73, 76, 73, 69, 66, 64],
    [4.70, 47, 62, 66, 71, 73, 71, 69, 66, 62, 61, 62],
    [10.45, 43, 59, 66, 69, 71, 69, 66],
    [14.15, 45, 61, 64, 69, 71, 73, 76, 73, 69, 64, 61],
    [19.50, 50, 62, 66, 69, 73, 76, 73, 69, 66, 62],
  ]
  for (const [start, root, ...melody] of phrases) {
    melody.forEach((pitch, i) => {
      const at = start + 0.39 * i
      const gain = [0.41, 0.2, 0.3, 0.17][i % 4]
      note(at, pitch, 0.64, gain, 0.22 * ((i % 3) - 1))
      note(at + 0.185, pitch + 12, 0.42, 0.09, i % 2 ? 0.38 : -0.38)
      if (i % 2 === 0) note(at, root - (i % 4 ? 5 : 0), 0.8, 0.22, 0)
    })
  }
  return buffer
}
