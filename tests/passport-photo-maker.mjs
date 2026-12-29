// End-to-end test for Passport & ID Photo Maker: preset & sheet grid math,
// 300 DPI single export dimensions, interactive framing, on-device AI background removal,
// 1:1 physical-scale printable PDF sheet, PDF Editor handoff, and responsive light/dark checks.
// Usage: BROWSER_CHANNEL=chrome node tests/passport-photo-maker.mjs [http://127.0.0.1:5173/]
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { PDFDocument } from 'pdf-lib'
import { PRESETS, mmToPx, mmToPt, computeSheetGrid } from '../tools/passport-photo-maker/presets.js'

const home = new URL(process.argv[2] || process.env.HUEKIT_TEST_URL || 'http://127.0.0.1:5173/')
const target = new URL('tools/passport-photo-maker/', home)

// Unit checks on physical dimensions & optimal sheet packing
{
  assert.equal(mmToPx(35), 413)
  assert.equal(mmToPx(45), 531)
  assert.equal(mmToPx(50.8), 600)
  const eu4x6 = computeSheetGrid(PRESETS.eu.wMm, PRESETS.eu.hMm, '4x6')
  assert.equal(eu4x6.count, 8, 'EU 35x45mm fits 8 photos (4x2) on 4x6')
  assert.ok(Math.abs(eu4x6.photoW - mmToPt(35)) < 0.01)
  assert.ok(Math.abs(eu4x6.photoH - mmToPt(45)) < 0.01)

  const us4x6 = computeSheetGrid(PRESETS.us.wMm, PRESETS.us.hMm, '4x6')
  assert.equal(us4x6.count, 6, 'US 2x2in fits 6 photos (2x3) on 4x6')

  const euA4 = computeSheetGrid(PRESETS.eu.wMm, PRESETS.eu.hMm, 'a4')
  assert.ok(euA4.count >= 20, 'EU 35x45mm fits at least 20 photos on A4')
}

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 960 }, acceptDownloads: true })
  const errors = []
  const requests = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', r => requests.push(r.url()))

  await page.goto(target.href, { waitUntil: 'networkidle' })

  // Generate a synthetic portrait fixture (head & shoulders on colored background)
  const portraitB64 = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 640; c.height = 800
    const g = c.getContext('2d')
    g.fillStyle = '#4e79a7'; g.fillRect(0, 0, 640, 800)
    // Shoulders
    g.fillStyle = '#242938'
    g.beginPath(); g.ellipse(320, 740, 210, 150, 0, 0, Math.PI * 2); g.fill()
    // Head
    g.fillStyle = '#e5b899'
    g.beginPath(); g.ellipse(320, 340, 118, 155, 0, 0, Math.PI * 2); g.fill()
    // Hair
    g.fillStyle = '#2c221e'
    g.beginPath(); g.ellipse(320, 240, 122, 85, 0, Math.PI, Math.PI * 2); g.fill()
    // Eyes
    g.fillStyle = '#1d1b1a'
    g.beginPath(); g.arc(276, 330, 10, 0, Math.PI * 2); g.arc(364, 330, 10, 0, Math.PI * 2); g.fill()
    return c.toDataURL('image/png').split(',')[1]
  })

  // Dropzone highlight check
  await page.evaluate(() => {
    const z = document.querySelector('#drop')
    const dt = new DataTransfer()
    dt.items.add(new File(['x'], 'me.png', { type: 'image/png' }))
    z.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })
  assert.equal(await page.locator('#drop').evaluate(z => z.classList.contains('over')), true)
  await page.evaluate(() => document.querySelector('#drop').dispatchEvent(new DragEvent('dragleave', { bubbles: true })))

  // Upload portrait
  await page.locator('#file').setInputFiles({
    name: 'portrait.png',
    mimeType: 'image/png',
    buffer: Buffer.from(portraitB64, 'base64'),
  })
  await page.locator('#work').waitFor({ state: 'visible' })
  await page.locator('#single-meta').filter({ hasText: '413 × 531 px' }).waitFor()

  // Switch to US 2×2 in and check exact 600×600 PNG output dimensions
  await page.locator('#preset').selectOption('us')
  await page.locator('#single-meta').filter({ hasText: '600 × 600 px' }).waitFor()

  const dlPng = page.waitForEvent('download')
  await page.locator('#dl-png').click()
  const pngFile = await dlPng
  assert.equal(pngFile.suggestedFilename(), 'portrait-us-300dpi.png')
  const pngBuf = await readFile(await pngFile.path())
  const dims = await page.evaluate(async b64 => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + b64
    await img.decode()
    return { w: img.naturalWidth, h: img.naturalHeight }
  }, pngBuf.toString('base64'))
  assert.deepEqual(dims, { w: 600, h: 600 })
  const density = pngBuf.indexOf(Buffer.from('pHYs'))
  assert.ok(density > 0)
  assert.equal(pngBuf.readUInt32BE(density + 4), 11811)
  assert.equal(pngBuf.readUInt32BE(density + 8), 11811)
  assert.equal(pngBuf[density + 12], 1)
  const dlJpg = page.waitForEvent('download')
  await page.locator('#dl-jpg').click()
  const jpg = await readFile(await (await dlJpg).path())
  const jfif = jpg.indexOf(Buffer.from([74,70,73,70,0]))
  assert.ok(jfif > 0)
  assert.equal(jpg[jfif + 7], 1)
  assert.equal(jpg.readUInt16BE(jfif + 8), 300)
  assert.equal(jpg.readUInt16BE(jfif + 10), 300)

  // Run on-device AI background removal and switch fill swatch
  await page.locator('#preset').selectOption('eu')
  await page.locator('#remove-bg').click()
  await page.locator('#swatch-wrap').waitFor({ state: 'visible', timeout: 60000 })
  await page.locator('.swatch', { hasText: 'Light Blue' }).click()
  assert.equal(await page.locator('.swatch', { hasText: 'Light Blue' }).getAttribute('aria-pressed'), 'true')

  // Download 1:1 printable cut-sheet PDF on 4×6 and verify page dimensions
  await page.locator('#auto-frame').click()
  await page.locator('#status', { hasText: 'Auto-framed' }).waitFor()
  const dlSheet = page.waitForEvent('download')
  await page.locator('#dl-sheet-jpg').click()
  const sheet = await readFile(await (await dlSheet).path())
  const jfifSheet = sheet.indexOf(Buffer.from([74,70,73,70,0]))
  assert.ok(jfifSheet > 0)
  assert.equal(sheet[jfifSheet + 7], 1)
  assert.equal(sheet.readUInt16BE(jfifSheet + 8), 300)
  assert.equal(sheet.readUInt16BE(jfifSheet + 10), 300)
  const sheetDims = await page.evaluate(async b64 => {
    const img = new Image()
    img.src = 'data:image/jpeg;base64,' + b64
    await img.decode()
    return { w: img.naturalWidth, h: img.naturalHeight }
  }, sheet.toString('base64'))
  assert.deepEqual(sheetDims, { w: 1800, h: 1200 })
  const dlPdf = page.waitForEvent('download')
  await page.locator('#dl-pdf').click()
  const pdfFile = await dlPdf
  assert.equal(pdfFile.suggestedFilename(), 'huekit-id-sheet-35x45mm-4x6.pdf')
  const pdfDoc = await PDFDocument.load(await readFile(await pdfFile.path()))
  assert.equal(pdfDoc.getPageCount(), 1)
  const { width: pw, height: ph } = pdfDoc.getPage(0).getSize()
  assert.ok((Math.round(pw) === 288 && Math.round(ph) === 432) || (Math.round(pw) === 432 && Math.round(ph) === 288), `4x6 size ${pw}x${ph}`)

  // Handoff PDF sheet to PDF Editor from memory
  const shelf = page.locator('#pdf-handoff .hk-result-shelf')
  await shelf.locator('.hk-result-pill', { hasText: 'PDF Editor' }).click()
  await page.locator('dialog.wf-stage .wf-bar [role=status]', { hasText: 'Opened from Passport & ID Photo' }).waitFor({ timeout: 60000 })
  await page.frameLocator('dialog.wf-stage iframe').locator('canvas').first().waitFor({ timeout: 60000 })
  await page.locator('dialog.wf-stage .wf-bar button').click()
  const leave = page.locator('dialog.wf-leave')
  if (await leave.isVisible().catch(() => false)) await leave.getByRole('button', { name: 'Continue anyway' }).click()
  await page.locator('dialog.wf-stage').waitFor({ state: 'detached' })

  assert.deepEqual(errors, [])
  assert.ok(requests.every(u => u.startsWith(home.origin + '/') || u.startsWith('data:') || u.startsWith('blob:')))
  await page.close()

  // Responsive light/dark zero overflow
  for (const [width, dark] of [[320, false], [390, true], [1280, true]]) {
    const p = await browser.newPage({ viewport: { width, height: 800 } })
    const errs = []
    p.on('pageerror', e => errs.push(e.message))
    await p.addInitScript(d => { try { localStorage.setItem('theme', d ? 'dark' : '') } catch {} }, dark)
    await p.goto(target.href, { waitUntil: 'networkidle' })
    await p.locator('#file').setInputFiles({
      name: 'portrait.png',
      mimeType: 'image/png',
      buffer: Buffer.from(portraitB64, 'base64'),
    })
    await p.locator('#work').waitFor({ state: 'visible' })
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow at ' + width)
    assert.equal(await p.evaluate(() => document.documentElement.classList.contains('dark')), dark)
    assert.deepEqual(errs, [])
    await p.close()
  }

  console.log('Passport & ID Photo Maker: preset & grid math, 300 DPI single export, AI background replacement, 1:1 printable PDF sheet, PDF Editor handoff, and responsive light/dark checks passed')
} finally {
  await browser.close()
}
