import '@fontsource-variable/dm-sans'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './styles.css'
import {
  createIcons, Keyboard, FolderOpen, Download, AudioLines, ZoomIn, ZoomOut,
  SkipBack, Play, Pause, Scissors, Volume2, VolumeX, RotateCcw,
  LockKeyhole, X,
} from 'lucide'
import {
  analyze, defaults, detect, plan, RATE, toOutput, toSource,
  type Analysis, type Edit, type Region, type Settings,
} from './dsp'
import { demo } from './demo'
import { channels, Player } from './player'
import { Timeline, seconds, time } from './timeline'
import { wav } from './wav'

createIcons({ icons: {
  Keyboard, FolderOpen, Download, AudioLines, ZoomIn, ZoomOut,
  SkipBack, Play, Pause, Scissors, Volume2, VolumeX, RotateCcw,
  LockKeyhole, X,
} })

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const button = (id: string) => byId<HTMLButtonElement>(id)
const input = (id: string) => byId<HTMLInputElement>(id)
const keys = Object.keys(defaults) as (keyof Settings)[]
const settings: Settings = { ...defaults }
const player = new Player(updateTransport)
const timeline = new Timeline(frame => {
  player.seek(player.edited ? toOutput(edit, frame) : frame)
  updateTransport()
})
const keptPauses = new Set<number>()
let audio: AudioBuffer
let analysis: Analysis
let candidates: Region[]
let edit: Edit
let animation = 0
let loading = false

function notice(message: string) {
  byId('notice').hidden = !message
  byId('notice').textContent = message
}

function sourceFrame() {
  return player.edited ? toSource(edit, player.frame) : player.frame
}

function tick() {
  const frame = player.frame
  timeline.move(player.edited ? toSource(edit, frame) : frame)
  byId('position').textContent = time(frame, 2)
  if (player.playing) animation = requestAnimationFrame(tick)
}

function updateTransport() {
  cancelAnimationFrame(animation)
  const label = player.playing ? 'Pausar' : 'Reproduzir'
  button('play').setAttribute('aria-label', label)
  button('play').title = label
  button('play').classList.toggle('playing', player.playing)
  button('original').setAttribute('aria-pressed', String(!player.edited))
  button('edited').setAttribute('aria-pressed', String(player.edited))
  byId('duration').textContent = time(player.length, 2)
  tick()
}

function toggle() {
  try {
    if (player.playing) player.pause()
    else player.play()
    updateTransport()
  } catch {
    notice('Não foi possível reproduzir. Verifique o dispositivo de áudio ou tente outro navegador.')
  }
}

function setMode(edited: boolean) {
  if (edited === player.edited || (edited && !edit.length)) return
  const playing = player.playing
  player.pause()
  const position = sourceFrame()
  player.edited = edited
  player.seek(edited ? toOutput(edit, position) : position)
  if (playing && player.frame < player.length) player.play()
  updateTransport()
}

function paintRange(range: HTMLInputElement) {
  const percentage = (Number(range.value) - Number(range.min)) / (Number(range.max) - Number(range.min))
  if (range.parentElement?.classList.contains('dial')) {
    range.parentElement.style.setProperty('--turn', (percentage * 270 - 135) + 'deg')
  }
  range.style.setProperty('--fill', 100 * percentage + '%')
}

function applyEdit(newFile = false) {
  player.pause()
  const position = newFile ? 0 : sourceFrame()
  const cuts = candidates.filter((_, index) => !keptPauses.has(index))
  edit = plan(audio.length, cuts)
  player.update(audio, edit)
  if (newFile) player.edited = true
  if (!edit.length) player.edited = false
  player.seek(player.edited ? toOutput(edit, position) : position)
  timeline.update(analysis, cuts)
  updateTransport()

  const removed = audio.length - edit.length
  const percent = (removed / audio.length * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })
  byId('saving').textContent = removed ? '−' + percent + '%' : '0%'
  byId('before').textContent = time(audio.length, 2)
  byId('after').textContent = time(edit.length, 2)
  byId('bar').style.width = edit.length / audio.length * 100 + '%'
  byId('stats').textContent = cuts.length
    ? cuts.length + (cuts.length === 1 ? ' corte' : ' cortes') + ' · −' + seconds(removed)
    : candidates.length ? 'Todas as pausas mantidas' : 'Sem cortes detectados'
  button('review').disabled = !candidates.length
  button('edited').disabled = button('save').disabled = !edit.length
  notice(edit.length ? '' : 'O corte removeria todo o áudio. Reduza o limiar ou mantenha uma pausa em Revisar cortes.')
}

function detectCuts(newFile = false) {
  keptPauses.clear()
  for (const key of keys) {
    paintRange(input(key))
    const text = settings[key] + (key === 'threshold' ? ' dB' : ' ms')
    input(key).setAttribute('aria-valuetext', text)
    document.querySelector<HTMLOutputElement>(`output[for="${key}"]`)!.value = text
  }
  candidates = detect(analysis, settings)
  applyEdit(newFile)
}

function load(buffer: AudioBuffer, filename?: string) {
  audio = buffer
  analysis = analyze(channels(audio), audio.sampleRate)
  const name = filename || 'Intervalos.wav'
  byId('filename').textContent = byId('filename').title = name
  byId('demo').hidden = Boolean(filename)
  byId('load-demo').hidden = !filename
  const lanes = byId('lanes')
  lanes.firstElementChild!.textContent = audio.numberOfChannels === 1 ? 'M' : 'L'
  byId('right-channel').hidden = audio.numberOfChannels === 1
  byId('format').textContent = '44,1 kHz · ' + (audio.numberOfChannels === 1 ? 'Mono' : 'Estéreo')
  detectCuts(true)
}

async function open(file?: File) {
  if (!file || loading) return
  player.pause()
  updateTransport()
  loading = true
  button('open').disabled = true
  document.querySelector('main')!.inert = true
  notice('Decodificando o áudio neste navegador…')
  try {
    const buffer = await player.decode(file)
    load(buffer, file.name)
  } catch (error) {
    notice(error instanceof Error && !(error instanceof DOMException)
      ? error.message
      : 'Não foi possível abrir este arquivo. Tente um áudio WAV ou MP3 válido.')
  } finally {
    input('file').value = ''
    button('open').disabled = false
    document.querySelector('main')!.inert = false
    loading = false
  }
}

function save() {
  try {
    const bytes = wav(channels(player.render()), RATE)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }))
    link.download = byId('filename').title.replace(/\.[^.]*$/, '') + '-editado.wav'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  } catch {
    notice('Não foi possível criar o WAV. Tente uma gravação mais curta.')
  }
}

function review() {
  player.pause()
  updateTransport()
  const list = byId('cutlist')
  list.replaceChildren()
  candidates.forEach((cut, index) => {
    const row = document.createElement('label')
    const check = document.createElement('input')
    check.type = 'checkbox'
    check.checked = !keptPauses.has(index)
    check.onchange = () => {
      if (check.checked) keptPauses.delete(index)
      else keptPauses.add(index)
      applyEdit()
    }
    const interval = document.createElement('span')
    interval.textContent = time(cut.start, 2) + ' – ' + time(cut.end, 2)
    const duration = document.createElement('strong')
    duration.textContent = seconds(cut.end - cut.start)
    row.append(check, interval, duration)
    list.append(row)
  })
  byId<HTMLDialogElement>('cuts').showModal()
}

button('select-all').onclick = () => {
  keptPauses.clear()
  document.querySelectorAll<HTMLInputElement>('#cutlist input').forEach(check => { check.checked = true })
  applyEdit()
}
button('review').onclick = review
button('help').onclick = button('guide').onclick = () => byId<HTMLDialogElement>('info').showModal()
document.querySelectorAll<HTMLButtonElement>('.close').forEach(el => {
  el.onclick = () => el.closest('dialog')?.close()
})

// Keep the native range (keyboard, screen readers, min/max/step).
// Drag anywhere on its face, or pick an absolute value on the outer scale.
function connectDial(range: HTMLInputElement) {
  const low = Number(range.min)
  const span = Number(range.max) - low
  let drag: {id:number, x:number, y:number, initial:number, moved:boolean} | undefined
  function set(value: number) {
    const prev = range.value
    range.value = String(value)
    if (range.value !== prev) range.dispatchEvent(new Event('input', {bubbles:true}))
  }
  // Some touch browsers also start a native horizontal drag, even when
  // pointerdown was canceled. Keep a single gesture owner on this input.
  range.addEventListener('touchstart', e => e.preventDefault(), {passive:false})
  range.onpointerdown = e => {
    if (e.button !== 0 || drag) return
    e.preventDefault()
    range.focus({preventScroll:true})
    range.setPointerCapture(e.pointerId)
    drag = {id:e.pointerId, x:e.clientX, y:e.clientY, initial:range.valueAsNumber, moved:false}
  }
  range.onpointermove = e => {
    if (!drag || drag.id !== e.pointerId) return
    const distance = (drag.y - e.clientY) + (e.clientX - drag.x)
    if (!drag.moved && Math.abs(distance) < 3) return
    drag.moved = true
    set(drag.initial + distance * span / 150)
  }
  range.onpointerup = e => {
    if (!drag || drag.id !== e.pointerId || drag.moved) return
    const box = range.getBoundingClientRect()
    const dx = e.clientX - box.left - box.width/2
    const dy = e.clientY - box.top - box.height/2
    if (Math.hypot(dx,dy) < box.width * .2) return
    const angle = Math.atan2(dx, -dy) * 180 / Math.PI
    if (Math.abs(angle) <= 145) set(low + (angle + 135) / 270 * span)
  }
  range.onlostpointercapture = () => { drag = undefined }
  document.querySelectorAll<HTMLButtonElement>('[data-control="' + range.id + '"]').forEach(b => {
    b.onclick = () => set(range.valueAsNumber + Number(b.dataset.step) * Number(range.step))
  })
}

for (const key of keys) {
  connectDial(input(key))
  input(key).oninput = () => {
    settings[key] = Number(input(key).value)
    detectCuts()
  }
}
button('reset').onclick = () => {
  Object.assign(settings, defaults)
  for (const key of keys) input(key).value = String(settings[key])
  detectCuts()
}
button('open').onclick = () => input('file').click()
input('file').onchange = () => void open(input('file').files?.[0])
button('load-demo').onclick = () => load(demo())
button('save').onclick = save
button('original').onclick = () => setMode(false)
button('edited').onclick = () => setMode(true)
button('play').onclick = toggle
button('rewind').onclick = () => { player.seek(0); updateTransport() }
button('plus').onclick = () => timeline.scale(2, sourceFrame())
button('minus').onclick = () => timeline.scale(0.5, sourceFrame())
button('fit').onclick = () => timeline.scale(0, sourceFrame())

const volume = input('volume')
let previousVolume = volume.value
function changeVolume() {
  const muted = !Number(volume.value)
  const label = muted ? 'Ativar som' : 'Silenciar'
  if (!muted) previousVolume = volume.value
  button('mute').classList.toggle('muted', muted)
  button('mute').setAttribute('aria-label', label)
  button('mute').title = label
  paintRange(volume)
  player.setVolume(Number(volume.value) / 100)
}
volume.oninput = changeVolume
button('mute').onclick = () => {
  volume.value = Number(volume.value) ? '0' : previousVolume
  changeVolume()
}

window.addEventListener('keydown', e => {
  if (loading || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return
  const seek = e.target === input('seek')
  if (e.target instanceof HTMLInputElement && !seek && e.code !== 'Space') return
  switch (e.code) {
    case 'Space':
      if (e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) return
      if (!e.repeat) toggle()
      break
    case 'KeyA': if (!e.repeat) setMode(!player.edited); break
    case 'Home': player.seek(0); updateTransport(); break
    case 'ArrowLeft':
    case 'ArrowRight':
      player.seek(player.frame + (e.code === 'ArrowLeft' ? -RATE : RATE))
      updateTransport()
      break
    default: return
  }
  e.preventDefault()
})
window.addEventListener('dragover', e => {
  if (!e.dataTransfer?.types.includes('Files')) return
  e.preventDefault()
  byId('drop').hidden = false
})
window.addEventListener('dragleave', e => { if (!e.relatedTarget) byId('drop').hidden = true })
window.addEventListener('drop', e => {
  e.preventDefault()
  byId('drop').hidden = true
  if (!document.querySelector('dialog[open]')) void open(e.dataTransfer?.files[0])
})

changeVolume()
load(demo())
