import { PRESETS, BG_COLORS, SHEETS, mmToPx, computeSheetGrid } from './presets.js'
import { buildPhotoSheetPdf } from './pdf.js'
import { withPrintDensity } from './print-density.js'
import { registerWorkflowReceiver } from '../../shared/workflow.js'
import { mountResultActions } from '../../shared/workflow-results.js'
import { bindDropzone } from '../../shared/dropzone.js'

const $ = id => document.getElementById(id)
const dim = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h })
const bgWorkerBase = new URL('../../background-remover/', document.location.href).href

let sourceImg = null // HTMLCanvasElement (capped at 3072px edge)
let cutoutMask = null // 320x320 alpha mask canvas from u2netp worker
let warmWorker = null
let runningBg = false
let bgJobId = 0
let fileName = 'passport-photo'
let loadVersion = 0
let busyExport = false

// Crop & transform state (normalized offset relative to preview/output size)
let zoom = 1
let panX = 0 // fraction of output width
let panY = 0 // fraction of output height
let rotation = 0 // degrees
let brightness = 100
let bgColor = '#ffffff'
let dragging = false
let dragStart = null

const say = (msg, warn = false) => {
  $('status').textContent = msg
  $('status').classList.toggle('warn', warn)
}

function activeSpec() {
  const id = $('preset').value
  const base = PRESETS[id] || PRESETS.eu
  if (id !== 'custom') return base
  const wMm = Math.max(20, Math.min(100, Number($('custom-w').value) || 35))
  const hMm = Math.max(20, Math.min(100, Number($('custom-h').value) || 45))
  return { ...base, wMm, hMm }
}

function stopWorker() {
  warmWorker?.terminate()
  warmWorker = null
  runningBg = false
}

function autoFrameFromMask() {
  if (!cutoutMask || !sourceImg) return
  const g = cutoutMask.getContext('2d')
  const { data, width: mw, height: mh } = g.getImageData(0, 0, cutoutMask.width, cutoutMask.height)
  let topY = mh
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      if (data[(y * mw + x) * 4 + 3] > 128) { topY = y; break }
    }
    if (topY < mh) break
  }
  if (topY >= mh) return
  // Measure horizontal center of the upper 35% of the foreground (head region)
  const headBandEnd = Math.min(mh, Math.round(topY + mh * 0.35))
  let sumX = 0, count = 0
  for (let y = topY; y < headBandEnd; y++) {
    for (let x = 0; x < mw; x++) {
      if (data[(y * mw + x) * 4 + 3] > 128) { sumX += x; count++ }
    }
  }
  if (!count) return
  const cxNorm = sumX / count / mw // 0..1 in source
  const topNorm = topY / mh // 0..1 in source
  const spec = activeSpec()
  const targetCrown = Math.max(0.06, spec.eyeFromTop - spec.headRatio * 0.45)
  const outW = mmToPx(spec.wMm), outH = mmToPx(spec.hMm)
  const coverScale = Math.max(outW / sourceImg.width, outH / sourceImg.height)
  const drawnW = sourceImg.width * coverScale * zoom
  const drawnH = sourceImg.height * coverScale * zoom
  panX = Math.max(-0.5, Math.min(0.5, ((0.5 - cxNorm) * drawnW) / outW))
  const crownOffset = (topNorm - 0.5) * drawnH
  const desiredCrownOffset = (targetCrown - 0.5) * outH
  panY = Math.max(-0.5, Math.min(0.5, (desiredCrownOffset - crownOffset) / outH))
  updateControls()
  say('Auto-framed head to biometric guide. Drag or zoom to fine-tune.')
}

function buildSourceCanvas() {
  if (!sourceImg) return null
  if (!cutoutMask || !$('use-cutout').checked) return sourceImg
  const full = dim(sourceImg.width, sourceImg.height)
  const g = full.getContext('2d')
  g.drawImage(sourceImg, 0, 0)
  g.globalCompositeOperation = 'destination-in'
  g.drawImage(cutoutMask, 0, 0, full.width, full.height)
  g.globalCompositeOperation = 'destination-over'
  g.fillStyle = bgColor
  g.fillRect(0, 0, full.width, full.height)
  return full
}

function renderCropped(outW, outH, { includeGuide = false } = {}) {
  const canvas = dim(outW, outH)
  const g = canvas.getContext('2d')
  g.fillStyle = cutoutMask && $('use-cutout').checked ? bgColor : '#ffffff'
  g.fillRect(0, 0, outW, outH)

  const src = buildSourceCanvas()
  if (src) {
    // Cover-fit scale so zoom=100% fills the frame cleanly
    const coverScale = Math.max(outW / src.width, outH / src.height)
    const s = coverScale * zoom
    g.save()
    if (brightness !== 100) g.filter = `brightness(${brightness}%)`
    g.translate(outW / 2 + panX * outW, outH / 2 + panY * outH)
    g.rotate((rotation * Math.PI) / 180)
    g.scale(s, s)
    g.drawImage(src, -src.width / 2, -src.height / 2)
    g.restore()
    if (src !== sourceImg) src.width = src.height = 1
  }

  if (includeGuide) {
    const spec = activeSpec()
    const headH = outH * spec.headRatio
    const headW = headH * 0.72
    const eyeY = outH * spec.eyeFromTop
    const crownY = Math.max(outH * 0.06, eyeY - headH * 0.45)
    const chinY = Math.min(outH * 0.94, crownY + headH)
    const centerY = (crownY + chinY) / 2

    g.save()
    g.strokeStyle = 'rgba(92, 60, 196, 0.85)'
    g.lineWidth = Math.max(1.5, outW / 220)
    g.setLineDash([Math.max(4, outW / 60), Math.max(3, outW / 75)])
    g.beginPath()
    g.ellipse(outW / 2, centerY, headW / 2, (chinY - crownY) / 2, 0, 0, Math.PI * 2)
    g.stroke()

    g.strokeStyle = 'rgba(24, 115, 77, 0.8)'
    g.setLineDash([3, 3])
    g.beginPath()
    g.moveTo(outW * 0.14, eyeY)
    g.lineTo(outW * 0.86, eyeY)
    g.stroke()

    g.setLineDash([])
    g.strokeStyle = 'rgba(92, 60, 196, 0.7)'
    g.beginPath()
    g.moveTo(outW * 0.36, crownY)
    g.lineTo(outW * 0.64, crownY)
    g.moveTo(outW * 0.36, chinY)
    g.lineTo(outW * 0.64, chinY)
    g.stroke()

    g.fillStyle = 'rgba(24, 115, 77, 0.92)'
    g.font = `700 ${Math.max(10, Math.round(outW / 34))}px system-ui, sans-serif`
    g.fillText('EYE LINE', outW * 0.15, eyeY - 4)
    g.restore()
  }

  return canvas
}

function drawStage() {
  if (!sourceImg) return
  const spec = activeSpec()
  const outW = mmToPx(spec.wMm)
  const outH = mmToPx(spec.hMm)
  const previewScale = Math.min(1, 520 / Math.max(outW, outH))
  const pw = Math.max(120, Math.round(outW * previewScale))
  const ph = Math.max(120, Math.round(outH * previewScale))

  const stage = $('stage-canvas')
  const rendered = renderCropped(pw, ph, { includeGuide: $('show-guide').checked })
  stage.width = pw
  stage.height = ph
  stage.getContext('2d').drawImage(rendered, 0, 0)
  rendered.width = rendered.height = 1

  $('spec-note').textContent = spec.note
  $('single-meta').textContent = `${outW} × ${outH} px · ${spec.wMm.toFixed(spec.wMm % 1 ? 1 : 0)} × ${spec.hMm.toFixed(spec.hMm % 1 ? 1 : 0)} mm @ 300 DPI`

  try {
    const grid = computeSheetGrid(spec.wMm, spec.hMm, $('sheet-size').value)
    const sheetSpec = SHEETS[$('sheet-size').value] || SHEETS['4x6']
    $('sheet-meta').textContent = `${grid.count} photos (${grid.cols} × ${grid.rows}) on ${sheetSpec.label} · exact 100% scale`
    $('dl-pdf').disabled = busyExport || runningBg
    $('dl-sheet-jpg').disabled = busyExport || runningBg
  } catch (err) {
    $('sheet-meta').textContent = err.message
    $('dl-pdf').disabled = true
    $('dl-sheet-jpg').disabled = true
  }
}

function updateControls() {
  const busy = runningBg || busyExport
  $('work').hidden = !sourceImg
  $('custom-dims').hidden = $('preset').value !== 'custom'
  $('zoom-val').textContent = `${Math.round(zoom * 100)}%`
  $('rotate-val').textContent = `${rotation}°`
  $('bright-val').textContent = `${brightness}%`

  $('remove-bg').disabled = busy || !sourceImg
  $('remove-bg').textContent = cutoutMask ? 'Re-run AI cutout' : 'Remove background (AI)'
  $('cancel-bg').hidden = !runningBg
  $('auto-frame').hidden = !cutoutMask
  $('use-cutout-wrap').hidden = !cutoutMask
  $('swatch-wrap').hidden = !cutoutMask || !$('use-cutout').checked

  $('dl-jpg').disabled = busy || !sourceImg
  $('dl-png').disabled = busy || !sourceImg
  $('dl-pdf').disabled = busy || !sourceImg
  $('dl-sheet-jpg').disabled = busy || !sourceImg

  for (const btn of $('swatches').children) {
    btn.setAttribute('aria-pressed', String(btn.dataset.hex === bgColor))
  }
  drawStage()
  photoHandoff.refresh()
  pdfHandoff.refresh()
}

async function exportSingle(mime = 'image/jpeg') {
  if (!sourceImg) throw Error('Choose a photo first.')
  const spec = activeSpec()
  const outW = mmToPx(spec.wMm)
  const outH = mmToPx(spec.hMm)
  const c = renderCropped(outW, outH, { includeGuide: false })
  const blob = await new Promise(r => c.toBlob(r, mime, mime === 'image/jpeg' ? 0.96 : undefined))
  c.width = c.height = 1
  if (!blob) throw Error('Could not export the photo.')
  const ext = mime === 'image/png' ? 'png' : 'jpg'
  return new File([await withPrintDensity(blob)], `${fileName}-${spec.id}-300dpi.${ext}`, { type: mime })
}

async function exportSheetJpg() {
  if (!sourceImg) throw Error('Choose a photo first.')
  const spec = activeSpec()
  const sheetId = $('sheet-size').value
  const grid = computeSheetGrid(spec.wMm, spec.hMm, sheetId)
  const ptToPx = 300 / 72
  const W = Math.round(grid.sheetW * ptToPx)
  const H = Math.round(grid.sheetH * ptToPx)
  const photoW = Math.round(grid.photoW * ptToPx)
  const photoH = Math.round(grid.photoH * ptToPx)
  const tile = renderCropped(photoW, photoH, { includeGuide: false })
  const sheet = dim(W, H)
  const g = sheet.getContext('2d', { alpha: false })
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, W, H)
  const cutGuides = $('cut-guides').checked
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const x = Math.round((grid.startX + c * (grid.photoW + grid.gap)) * ptToPx)
      const yTopPt = grid.startYTop - r * (grid.photoH + grid.gap)
      const y = Math.round((grid.sheetH - yTopPt) * ptToPx)
      g.drawImage(tile, x, y, photoW, photoH)
      if (cutGuides) {
        g.strokeStyle = '#c8c6d0'
        g.lineWidth = 1.5
        g.strokeRect(x, y, photoW, photoH)
      }
    }
  }
  tile.width = tile.height = 1
  const blob = await new Promise(res => sheet.toBlob(res, 'image/jpeg', 0.96))
  sheet.width = sheet.height = 1
  if (!blob) throw Error('Could not create Kiosk JPG sheet.')
  return new File([await withPrintDensity(blob)], `huekit-id-sheet-${Math.round(spec.wMm)}x${Math.round(spec.hMm)}mm-${sheetId}-300dpi.jpg`, { type: 'image/jpeg' })
}

async function exportSheetPdf() {
  if (!sourceImg) throw Error('Choose a photo first.')
  const spec = activeSpec()
  const single = await exportSingle('image/jpeg')
  const bytes = new Uint8Array(await single.arrayBuffer())
  const res = await buildPhotoSheetPdf({
    imageBytes: bytes,
    mimeType: 'image/jpeg',
    photoMmW: spec.wMm,
    photoMmH: spec.hMm,
    sheetId: $('sheet-size').value,
    cutGuides: $('cut-guides').checked,
    label: spec.id.toUpperCase(),
  })
  return res.file
}

const setExportBusy = on => {
  busyExport = on
  updateControls()
}

const photoHandoff = mountResultActions($('photo-handoff'), {
  source: 'passport-photo-maker',
  mime: 'image/png',
  enabled: () => Boolean(sourceImg) && !runningBg && !busyExport,
  file: () => exportSingle('image/png'),
  status: msg => say(msg),
  busy: setExportBusy,
  layout: 'shelf',
  maxPills: 3,
  title: 'Open photo in another tool',
})

const pdfHandoff = mountResultActions($('pdf-handoff'), {
  source: 'passport-photo-maker',
  mime: 'application/pdf',
  enabled: () => Boolean(sourceImg) && !runningBg && !busyExport,
  file: exportSheetPdf,
  status: msg => say(msg),
  busy: setExportBusy,
  layout: 'shelf',
  maxPills: 3,
  title: 'Open PDF sheet in another tool',
})

function triggerDownload(file) {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.hidden = true
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

// Build background fill swatches
for (const sw of BG_COLORS) {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'swatch'
  btn.dataset.hex = sw.hex
  btn.setAttribute('aria-pressed', String(sw.hex === bgColor))
  const dot = document.createElement('i')
  dot.style.background = sw.hex
  btn.append(dot, document.createTextNode(sw.label))
  btn.onclick = () => {
    bgColor = sw.hex
    updateControls()
  }
  $('swatches').append(btn)
}

function resetFraming() {
  zoom = 1
  panX = 0
  panY = 0
  rotation = 0
  brightness = 100
  $('zoom').value = '100'
  $('rotate').value = '0'
  $('bright').value = '100'
  updateControls()
}

async function openImageFile(f) {
  if (!f) return false
  const v = ++loadVersion
  if (runningBg) stopWorker()
  if (f.size > 25 * 1024 * 1024) {
    say('Choose an image smaller than 25 MB.', true)
    return false
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type) && !/\.(jpe?g|png|webp)$/i.test(f.name)) {
    say('Choose a JPG, PNG or WebP image.', true)
    return false
  }
  say('Opening photo…')
  const url = URL.createObjectURL(f)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    if (v !== loadVersion) return false
    if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 24000000) {
      throw Error('Use an image under 24 megapixels.')
    }
    const s = Math.min(1, 3072 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = dim(Math.max(1, Math.round(img.naturalWidth * s)), Math.max(1, Math.round(img.naturalHeight * s)))
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    sourceImg = c
    cutoutMask = null
    fileName = (f.name.replace(/\.[^.]*$/, '') || 'passport-photo').replace(/[\x00-\x1f<>:"/\\|?*]/g, '-')
    $('file-info').textContent = `${f.name} · ${c.width} × ${c.height} px`
    resetFraming()
    say('Photo ready. Drag to align with the oval, or click Remove background (AI).')
    return true
  } catch (err) {
    if (v === loadVersion) {
      say(err?.message || 'Could not open this image. Choose a valid JPG, PNG or WebP photo.', true)
    }
    return false
  } finally {
    URL.revokeObjectURL(url)
  }
}

$('file').onchange = async e => {
  const f = e.target.files[0]
  e.target.value = ''
  if (f) await openImageFile(f)
}

bindDropzone(
  $('drop'),
  files => {
    if (files.length > 1) {
      say('Choose one portrait photo at a time.', true)
      return
    }
    if (files[0]) void openImageFile(files[0])
  },
  { disabled: () => runningBg || busyExport }
)

// Interactive pan dragging on the crop canvas
const stage = $('stage-canvas')
stage.addEventListener('pointerdown', e => {
  if (!sourceImg) return
  dragging = true
  stage.setPointerCapture(e.pointerId)
  dragStart = { x: e.clientX, y: e.clientY, panX, panY }
})
stage.addEventListener('pointermove', e => {
  if (!dragging || !dragStart) return
  const rect = stage.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  panX = Math.max(-0.8, Math.min(0.8, dragStart.panX + (e.clientX - dragStart.x) / rect.width))
  panY = Math.max(-0.8, Math.min(0.8, dragStart.panY + (e.clientY - dragStart.y) / rect.height))
  drawStage()
})
const endDrag = () => { dragging = false; dragStart = null }
stage.addEventListener('pointerup', endDrag)
stage.addEventListener('pointercancel', endDrag)

// Controls
$('preset').onchange = updateControls
$('custom-w').oninput = updateControls
$('custom-h').oninput = updateControls
$('show-guide').onchange = drawStage
$('auto-frame').onclick = autoFrameFromMask
$('reset-crop').onclick = resetFraming
$('sheet-size').onchange = updateControls
$('cut-guides').onchange = updateControls
$('use-cutout').onchange = updateControls

$('zoom').oninput = e => { zoom = Number(e.target.value) / 100; updateControls() }
$('rotate').oninput = e => { rotation = Number(e.target.value); updateControls() }
$('bright').oninput = e => { brightness = Number(e.target.value); updateControls() }

// On-device AI background removal (warm persistent u2netp worker)
$('remove-bg').onclick = () => {
  if (!sourceImg || runningBg) return
  const c = dim(320, 320)
  const g = c.getContext('2d')
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, 320, 320)
  g.drawImage(sourceImg, 0, 0, 320, 320)
  const rgba = g.getImageData(0, 0, 320, 320).data
  const myJob = ++bgJobId
  const fail = msg => { stopWorker(); say(msg, true); updateControls() }
  try {
    if (!warmWorker) warmWorker = new Worker(bgWorkerBase + 'worker.js', { type: 'module' })
    runningBg = true
    updateControls()
    say('Starting on-device AI cutout…')
    warmWorker.onerror = () => fail('The local AI cutout engine could not start.')
    warmWorker.onmessage = ({ data }) => {
      if (!runningBg || data.jobId !== myJob) return
      if (data.error) { runningBg = false; say('Could not remove background. ' + data.error, true); updateControls(); return }
      if (data.message) { say(data.message); return }
      const m = dim(320, 320)
      const mg = m.getContext('2d')
      const imgData = mg.createImageData(320, 320)
      for (let i = 0; i < data.mask.length; i++) imgData.data[i * 4 + 3] = data.mask[i]
      mg.putImageData(imgData, 0, 0)
      cutoutMask = m
      $('use-cutout').checked = true
      runningBg = false
      say('Background replaced. Use Auto-frame head, choose a fill swatch, or download.')
      updateControls()
    }
    warmWorker.postMessage({ base: bgWorkerBase, rgba, jobId: myJob }, [rgba.buffer])
  } catch {
    fail('This browser could not start the local AI cutout engine.')
  }
}

$('cancel-bg').onclick = () => {
  stopWorker()
  say('Background removal canceled.')
  updateControls()
}

// Download buttons
$('dl-jpg').onclick = async () => {
  if (!sourceImg || busyExport) return
  setExportBusy(true)
  try {
    const file = await exportSingle('image/jpeg')
    triggerDownload(file)
    say(`Downloaded ${file.name}.`)
  } catch (err) {
    say(err?.message || 'Could not export JPG.', true)
  } finally {
    setExportBusy(false)
  }
}

$('dl-png').onclick = async () => {
  if (!sourceImg || busyExport) return
  setExportBusy(true)
  try {
    const file = await exportSingle('image/png')
    triggerDownload(file)
    say(`Downloaded ${file.name}.`)
  } catch (err) {
    say(err?.message || 'Could not export PNG.', true)
  } finally {
    setExportBusy(false)
  }
}

$('dl-pdf').onclick = async () => {
  if (!sourceImg || busyExport) return
  setExportBusy(true)
  say('Creating 100%-scale print sheet PDF…')
  try {
    const file = await exportSheetPdf()
    triggerDownload(file)
    say(`Downloaded ${file.name}. Print at 100% (Actual Size).`)
  } catch (err) {
    say(err?.message || 'Could not create print sheet PDF.', true)
  } finally {
    setExportBusy(false)
  }
}

$('dl-sheet-jpg').onclick = async () => {
  if (!sourceImg || busyExport) return
  setExportBusy(true)
  say('Creating 300 DPI Kiosk JPG print sheet…')
  try {
    const file = await exportSheetJpg()
    triggerDownload(file)
    say(`Downloaded ${file.name}. Ready for photo kiosk printing.`)
  } catch (err) {
    say(err?.message || 'Could not create Kiosk JPG sheet.', true)
  } finally {
    setExportBusy(false)
  }
}

window.addEventListener('pagehide', () => {
  stopWorker()
})

registerWorkflowReceiver(
  'passport-photo-maker',
  () => !sourceImg && !runningBg && !busyExport,
  file => openImageFile(file)
)
