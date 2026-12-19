import { RATE, splice, type Edit } from './dsp'

export const channels = (buffer: AudioBuffer) =>
  Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i))

/** One disposable source per play or seek. The context clock is authoritative. */
export class Player {
  private ctx?: AudioContext
  private node?: AudioBufferSourceNode
  private startTime = 0
  private pausedAt = 0
  private rendered?: AudioBuffer
  private gain?: GainNode
  private volume = 0.85
  private edit!: Edit
  private audio!: AudioBuffer
  edited = true

  constructor(private onEnd: () => void) {}

  get playing() { return Boolean(this.node) }
  get length() { return this.edited ? this.edit.length : this.audio.length }
  get frame() {
    return this.node && this.ctx
      ? Math.min(this.length, Math.round((this.ctx.currentTime - this.startTime) * RATE))
      : this.pausedAt
  }

  setVolume(value: number) {
    this.volume = value
    if (this.gain && this.ctx) this.gain.gain.setTargetAtTime(value, this.ctx.currentTime, 0.01)
  }

  update(audio: AudioBuffer, edit: Edit) {
    this.pause()
    this.audio = audio
    this.edit = edit
    this.rendered = undefined
  }

  private context() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: RATE })
      this.gain = this.ctx.createGain()
      this.gain.gain.value = this.volume
      this.gain.connect(this.ctx.destination)
    }
    return this.ctx
  }

  async decode(file: File) {
    if (file.size > 48 * 1024 ** 2) throw new Error('O limite é 48 MB por arquivo.')
    const audio = await this.context().decodeAudioData(await file.arrayBuffer())
    if (audio.numberOfChannels > 2) throw new Error('Use um arquivo mono ou estéreo.')
    if (audio.duration > 300) throw new Error('Use um trecho de até 5 minutos.')
    return audio
  }

  render() {
    if (!this.edit.length) throw new Error('Nenhum trecho de áudio foi mantido.')
    if (this.edit.length === this.audio.length) return this.audio
    if (!this.rendered) {
      const result = new AudioBuffer({
        length: this.edit.length, numberOfChannels: this.audio.numberOfChannels, sampleRate: RATE,
      })
      channels(this.audio).forEach((channel, i) => splice(channel, result.getChannelData(i), this.edit, RATE))
      this.rendered = result
    }
    return this.rendered
  }

  play() {
    if (!this.length || this.node) return
    const ctx = this.context()
    if (ctx.state !== 'running') void ctx.resume()
    if (this.pausedAt >= this.length) this.pausedAt = 0
    const source = ctx.createBufferSource()
    source.buffer = this.edited ? this.render() : this.audio
    source.connect(this.gain!)
    source.onended = () => {
      if (this.node === source) {
        this.node = undefined
        this.pausedAt = this.length
        this.onEnd()
      }
    }
    const offset = this.pausedAt / RATE
    const now = ctx.currentTime
    source.start(now, offset)
    this.startTime = now - offset
    this.node = source
  }

  pause() {
    this.pausedAt = this.frame
    this.node?.stop()
    this.node?.disconnect()
    this.node = undefined
  }

  seek(frame: number) {
    const playing = this.playing
    this.pause()
    this.pausedAt = Math.max(0, Math.min(this.length, Math.round(frame)))
    if (playing && this.pausedAt < this.length) this.play()
  }
}
