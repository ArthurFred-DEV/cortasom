import test from 'node:test'
import assert from 'node:assert/strict'
import { analyze, defaults, detect, plan, RATE, splice, toOutput, toSource } from '../src/dsp'
import { wav } from '../src/wav'

// At 1 kHz each array element represents one millisecond.
const signal = (n: number, value = 0) => new Float32Array(n).fill(value)
const options = { threshold: -20, minimumMs: 100, marginMs: 20 }

test('RMS is evaluated before channel mixing, including anti-phase stereo', () => {
  const a = signal(200, 0.5)
  const b = signal(200, -0.5)
  assert.deepEqual(detect(analyze([a, b], 1000), options), [])
  assert.deepEqual(detect(analyze([signal(200), b], 1000), options), [])
})

test('the visual envelope preserves left and right peaks independently', () => {
  const left = signal(20, 0).fill(-0.75, 0, 10)
  const right = signal(20, 0).fill(0.25, 10)
  const a = analyze([left, right], 1000)
  assert.deepEqual([...a.channelPeaks[0]], [0.75, 0])
  assert.deepEqual([...a.channelPeaks[1]], [0, 0.25])
  assert.deepEqual([...a.peaks], [0.75, 0.25])
  assert.equal(analyze([left], 1000).channelPeaks.length, 1)
})

test('a partial final window uses its actual sample count', () => {
  const a = analyze([signal(11, 0.5)], 1000)
  assert.equal(a.rms.length, 2)
  assert.equal(a.rms[1], 0.5)
  assert.equal(a.peaks[1], 0.5)
})

test('minimum duration is inclusive and checked before padding', () => {
  const input = signal(500, 0.5)
  input.fill(0, 20, 110)
  input.fill(0, 180, 280)
  const a = analyze([input], 1000)
  assert.deepEqual(detect(a, options), [{ start: 200, end: 260 }])
  assert.deepEqual(detect(a, { ...options, marginMs: 50 }), [])
})

test('leading and trailing pauses only need padding next to sound', () => {
  const input = signal(417).fill(0.5, 130, 300)
  assert.deepEqual(detect(analyze([input], 1000), options), [
    { start: 0, end: 110 }, { start: 320, end: 417 },
  ])
})

test('a quiet sound becomes silence at a higher threshold', () => {
  const a = analyze([signal(500, 0.05)], 1000)
  assert.deepEqual(detect(a, options), [{ start: 0, end: 500 }])
  assert.deepEqual(detect(a, { ...options, threshold: -32 }), [])
})

test('a fully silent track can be detected without an invalid output buffer', () => {
  const a = analyze([signal(RATE)], RATE)
  const edit = plan(a.length, detect(a, defaults))
  assert.equal(edit.length, 0)
  assert.deepEqual(edit.segments, [])
  assert.equal(toOutput(edit, RATE / 2), 0)
  assert.equal(toSource(edit, 0), RATE)
  assert.throws(() => wav([signal(0)], RATE))
})

test('source positions in a cut snap to the next segment', () => {
  const edit = plan(130, [{ start: 0, end: 20 }, { start: 50, end: 70 }, { start: 110, end: 130 }])
  assert.equal(edit.length, 70)
  assert.equal(toSource(edit, 0), 20)
  assert.equal(toSource(edit, 29), 49)
  assert.equal(toSource(edit, 30), 70)
  assert.equal(toOutput(edit, 58), 30)
  assert.equal(toOutput(edit, 122), 70)
  assert.equal(toSource(edit, edit.length), 130)
})

test('every retained sample round-trips through both timelines', () => {
  for (let mask = 0; mask < 256; mask++) {
    const cuts = Array.from({ length: 8 }, (_, i) => ({ start: 8 * i, end: 8 * i + 3 }))
      .filter((_, i) => mask & (1 << i))
    const edit = plan(64, cuts)
    const expected = Array.from({ length: 64 }, (_, i) => i)
      .filter(i => !cuts.some(cut => cut.start <= i && i < cut.end))
    assert.equal(edit.length, expected.length)
    expected.forEach((frame, output) => {
      assert.equal(toSource(edit, output), frame)
      assert.equal(toOutput(edit, frame), output)
    })
  }
})

test('the splice keeps exterior samples intact and fades the join', () => {
  const edit = plan(32, [{ start: 12, end: 20 }])
  const original = signal(32, 1)
  const output = signal(edit.length)
  splice(original, output, edit, 1000)
  assert.equal(output[0], 1)
  assert.equal(output[23], 1)
  assert.deepEqual([...output.slice(8, 16)], [0.75, 0.5, 0.25, 0, 0, 0.25, 0.5, 0.75])
  assert.deepEqual(original, signal(32, 1))
})

test('a no-op edit copies the complete signal, including both edges', () => {
  const original = Float32Array.of(0.2, -0.4, 0.7, -0.9)
  const output = signal(4)
  splice(original, output, plan(4, []), RATE)
  assert.deepEqual(output, original)
})

test('invalid channels and overlapping cuts are rejected', () => {
  assert.throws(() => analyze([], RATE))
  assert.throws(() => analyze([signal(2), signal(1)], RATE))
  assert.throws(() => plan(10, [{ start: 0, end: 4 }, { start: 2, end: 6 }]))
  assert.throws(() => plan(10, [{ start: 1, end: 12 }]))
  assert.throws(() => wav([signal(2), signal(4)], RATE))
})

test('WAV header, stereo order, full scale and clipping', () => {
  const file = wav([Float32Array.of(-1, 0, 1.5), Float32Array.of(1, -1.5, 0.5)], RATE)
  const view = new DataView(file)
  const text = (start: number, n: number) => new TextDecoder().decode(file.slice(start, start + n))
  assert.equal(text(0, 4), 'RIFF')
  assert.equal(text(8, 8), 'WAVEfmt ')
  assert.equal(text(36, 4), 'data')
  assert.equal(view.getUint32(4, true), file.byteLength - 8)
  assert.equal(view.getUint16(20, true), 1)
  assert.equal(view.getUint16(22, true), 2)
  assert.equal(view.getUint32(24, true), RATE)
  assert.equal(view.getUint32(28, true), RATE * 4)
  assert.equal(view.getUint16(32, true), 4)
  assert.equal(view.getUint16(34, true), 16)
  assert.equal(view.getUint32(40, true), 12)
  assert.deepEqual(Array.from({ length: 6 }, (_, i) => view.getInt16(44 + 2 * i, true)),
    [-32768, 32767, 0, -32768, 32767, 16384])
})
