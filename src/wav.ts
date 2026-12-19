/** PCM signed 16-bit, interleaved, little endian. No input metadata is copied. */
export function wav(channels: Float32Array[], rate: number): ArrayBuffer {
  const count = channels.length
  const frames = channels[0]?.length
  if (![1, 2].includes(count) || !frames || channels.some(c => c.length !== frames)) {
    throw new Error('A exportação requer áudio mono ou estéreo.')
  }
  const size = count * frames * 2
  const data = new ArrayBuffer(44 + size)
  const view = new DataView(data)
  function tag(offset: number, name: string) {
    for (let i = 0; i < name.length; i++) view.setUint8(offset + i, name.charCodeAt(i))
  }
  tag(0, 'RIFF')
  view.setUint32(4, 36 + size, true)
  tag(8, 'WAVE')
  tag(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, count, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * count * 2, true)
  view.setUint16(32, count * 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, size, true)
  let offset = 44
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < count; c++) {
      const x = Math.max(-1, Math.min(1, channels[c][i]))
      view.setInt16(offset, Math.round(x < 0 ? x * 32768 : x * 32767), true)
      offset += 2
    }
  }
  return data
}
