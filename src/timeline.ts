import { RATE, type Analysis, type Region } from './dsp'

const pad = (n: number) => String(n).padStart(2, '0')

export function time(frame: number, decimals = 1) {
  const unit = 10 ** decimals
  const t = Math.round(frame / RATE * unit)
  const sec = Math.floor(t / unit)
  const fraction = decimals ? '.' + String(t % unit).padStart(decimals, '0') : ''
  return pad(Math.floor(sec / 60)) + ':' + pad(sec % 60) + fraction
}

export function seconds(frame: number) {
  return (frame / RATE).toFixed(2).replace('.', ',') + ' s'
}

export class Timeline {
  private ctx: CanvasRenderingContext2D
  private left = 0
  private zoom = 1
  private analysis!: Analysis
  private cuts: Region[] = []
  private canvas = document.querySelector<HTMLCanvasElement>('#plot')!
  private cursor = document.querySelector<HTMLElement>('#cursor')!
  private probe = document.querySelector<HTMLElement>('#probe')!
  private slider = document.querySelector<HTMLInputElement>('#seek')!

  constructor(lookup: (sample: number) => void) {
    this.ctx = this.canvas.getContext('2d')!
    this.slider.onpointermove = event => {
      if (event.pointerType !== 'mouse') return
      const rect = this.canvas.getBoundingClientRect()
      const x = event.clientX - rect.left
      const frame = this.left + x / rect.width * this.span
      const cut = this.cuts.find(c => frame >= c.start && frame < c.end)
      this.probe.textContent = time(frame, 2) + (cut ? ' · Corte de ' + seconds(cut.end - cut.start) : '')
      this.probe.hidden = false
      const half = this.probe.offsetWidth / 2
      this.probe.style.left = Math.max(half, Math.min(x, rect.width - half)) + 'px'
    }
    this.slider.onpointerleave = () => { this.probe.hidden = true }
    this.slider.oninput = () => lookup(Number(this.slider.value))
    new ResizeObserver(() => this.draw()).observe(this.canvas)
    document.fonts.ready.then(() => this.draw())
  }

  private get span() { return this.analysis.length / this.zoom }

  update(analysis: Analysis, cuts: Region[]) {
    if (analysis !== this.analysis) {
      this.zoom = 1
      this.left = 0
    }
    this.analysis = analysis
    this.cuts = cuts
    this.draw()
  }

  scale(value: number, frame: number) {
    this.zoom = value === 0 ? 1 : Math.max(1, Math.min(16, this.zoom * value))
    this.left = this.offset(frame, 0.5)
    this.draw()
    this.move(frame)
  }

  private offset(frame: number, bias: number) {
    return Math.max(0, Math.min(this.analysis.length - this.span, frame - this.span * bias))
  }

  move(frame: number) {
    if (frame < this.left || frame > this.left + this.span) {
      this.left = this.offset(frame, 0.12)
      this.draw()
    }
    this.slider.value = String(frame)
    this.slider.setAttribute('aria-valuetext', time(frame))
    this.cursor.style.left = ((frame - this.left) / this.span * 100) + '%'
  }

  private draw() {
    if (!this.analysis) return
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    if (!w || !h) return
    const ctx = this.ctx
    const ratio = Math.min(devicePixelRatio || 1, 3)
    this.canvas.width = Math.round(w * ratio)
    this.canvas.height = Math.round(h * ratio)
    ctx.scale(ratio, ratio)
    const x = (frame: number) => (frame - this.left) / this.span * w

    document.querySelector('#fit')!.textContent = this.zoom + '×'
    document.querySelector<HTMLButtonElement>('#minus')!.disabled = this.zoom === 1
    document.querySelector<HTMLButtonElement>('#plus')!.disabled = this.zoom === 16
    this.slider.min = String(Math.round(this.left))
    this.slider.max = String(Math.round(this.left + this.span))

    const axis = 34
    const { channelPeaks, window } = this.analysis
    const trackHeight = (h - axis) / channelPeaks.length
    ctx.fillStyle = '#171b19'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#242925'
    ctx.fillRect(0, 0, w, axis)
    ctx.fillStyle = '#ffffff13'
    ctx.fillRect(0, axis, w, 1)
    if (channelPeaks.length > 1) ctx.fillRect(0, axis + trackHeight, w, 1)
    ctx.font = '500 11px "IBM Plex Mono", monospace'
    const spacing = 78 / w * this.span / RATE
    const tick = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 3, 5, 10, 15, 20, 30, 60, 90]
      .find(n => n >= spacing) ?? 120
    const dx = tick * RATE / 5
    for (let i = Math.ceil(this.left / dx); i * dx < this.left + this.span; i++) {
      const at = Math.round(x(i * dx))
      const major = i % 5 === 0
      ctx.fillStyle = major ? '#ffffff14' : '#ffffff06'
      ctx.fillRect(at, axis, 1, h - axis)
      ctx.fillStyle = major ? '#8c938a' : '#565d55'
      ctx.fillRect(at, axis - (major ? 8 : 5), 1, major ? 8 : 5)
      if (major && at < w - 48) {
        ctx.fillStyle = '#ccd0bc'
        ctx.fillText(time(i * dx, tick >= 1 ? 0 : tick >= 0.1 ? 1 : 2), at + 7, 18)
      }
    }

    // Draw a separate, peak-held envelope for each channel. The fine
    // horizontal scan lines belong to the display, not the audio data.
    const pitch = w < 700 ? 1.5 : 2
    channelPeaks.forEach((peaks, channel) => {
      const middle = axis + (channel + .5) * trackHeight
      ctx.fillStyle = '#9eb08052'
      ctx.fillRect(0, Math.round(middle), w, 1)
      const color = ctx.createLinearGradient(0, middle-trackHeight/2, 0, middle+trackHeight/2)
      color.addColorStop(0, '#f2ffbd')
      color.addColorStop(.5, '#b8ef78')
      color.addColorStop(1, '#9fc986')
      ctx.fillStyle = color
      for (let i = 0; i < w; i += pitch) {
        const start = Math.floor((this.left + i / w * this.span) / window)
        const end = Math.min(peaks.length, Math.ceil((this.left + (i + pitch) / w * this.span) / window))
        let peak = 0
        for (let j = start; j < end; j++) peak = Math.max(peak, peaks[j])
        const amplitude = Math.max(.55, Math.min(1, peak ** .8 * 1.24) * trackHeight * .45)
        ctx.fillRect(i, middle - amplitude, pitch-.3, 2 * amplitude)
      }
    })
    ctx.fillStyle = '#1017141d'
    for (let y=axis+1; y<h; y+=4) ctx.fillRect(0,y,w,1)

    for (const cut of this.cuts) {
      const start = x(cut.start)
      const end = x(cut.end)
      if (end < 0 || start > w) continue
      const width = Math.max(1, end - start)
      ctx.save()
      ctx.beginPath()
      ctx.rect(start, axis, width, h - axis)
      ctx.clip()
      ctx.fillStyle = '#f66b322b'
      ctx.fillRect(start, axis, width, h - axis)
      ctx.strokeStyle = '#ff946747'
      ctx.beginPath()
      for (let px = Math.max(0, start) - h; px < Math.min(end, w); px += 8) {
        ctx.moveTo(px, h)
        ctx.lineTo(px + h - axis, axis)
      }
      ctx.stroke()
      ctx.fillStyle = '#ff854f'
      ctx.fillRect(start, axis, 1, h - axis)
      ctx.fillRect(end - 1, axis, 1, h - axis)
      ctx.fillRect(start, axis, width, 3)
      if (width > 24) {
        const center = start + width / 2
        ctx.translate(center, (h+axis)/2)
        ctx.fillStyle = '#ff854f'
        ctx.beginPath()
        ctx.roundRect(-11, -11, 22, 22, 3)
        ctx.fill()
        ctx.strokeStyle = '#1b1b16'
        ctx.lineWidth = 1.4
        ctx.lineCap = 'round'
        for (const side of [-1, 1]) {
          ctx.beginPath()
          ctx.arc(-3.8, side * 3.8, 1.75, 0, Math.PI * 2)
          ctx.stroke()
          ctx.beginPath()
          ctx.moveTo(-2.5, side * 2.5)
          ctx.lineTo(5, -5 * side)
          ctx.stroke()
        }
      }
      ctx.restore()
    }
  }
}
