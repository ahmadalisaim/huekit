// Verification test for all v2 tool upgrades and Desktop badge parity:
// - Protect PDF strength meter + permission controls
// - Background Remover refine brush (Erase/Restore/Reset) + Copy PNG button
// - Passport Photo Maker Auto-frame head + 300 DPI Kiosk JPG sheet export
// - Invoice Generator SEPA/EPC Payment QR decode + local profile auto-increment + Draft JSON
// - Batch Workspace Unlock PDF batch decryption
// - Desktop dashboard capability chips & badge search
// Usage: BROWSER_CHANNEL=chrome node tests/perf-and-upgrades.mjs [http://127.0.0.1:5173/]
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { chromium } from 'playwright'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { encrypt, run as qpdfRun } from '../public/protect-pdf/index.js'

const require = createRequire(import.meta.url)
const home = new URL(process.argv[2] || process.env.HUEKIT_TEST_URL || 'http://127.0.0.1:5173/')

const subset = process.env.HUEKIT_REVIEW_SECTIONS?.split(',')
const selected = n => !subset || subset.includes(String(n))
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
try {
  // 1. Protect PDF: strength meter + custom permission flags
  if (selected(1)) {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })
    const errs = []
    p.on('pageerror', e => errs.push(e.message))
    await p.goto(new URL('tools/protect-pdf/', home).href, { waitUntil: 'networkidle' })
    const doc = await PDFDocument.create()
    doc.addPage([400, 300])
    await p.locator('#file').setInputFiles({ name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
    await p.locator('#pass').fill('short')
    await p.locator('#strength-label', { hasText: 'Too short' }).waitFor()
    await p.locator('#pass').fill('StrongPass!2026#')
    await p.locator('#strength-label', { hasText: 'Strong' }).waitFor()
    await p.locator('#confirm').fill('StrongPass!2026#')
    await p.locator('.perm-box summary').click()
    await p.locator('#perm-print').selectOption('none')
    await p.locator('#perm-extract').uncheck()
    assert.equal(await p.locator('#run').isDisabled(), true)
    await p.locator('#owner').fill('Owner-Secret!2026')
    await p.locator('#owner-confirm').fill('Owner-Secret!2026')
    await p.locator('#run').click()
    await p.locator('#result').waitFor({ state: 'visible', timeout: 30000 })
    const dl = p.waitForEvent('download')
    await p.locator('#download').click()
    const outBytes = new Uint8Array(await readFile(await (await dl).path()))
    const info = await qpdfRun(['--show-encryption', '--password=StrongPass!2026#', 'input.pdf'], { 'input.pdf': outBytes })
    assert.equal(info.exitCode, 0)
    assert.match(info.stdout, /print low resolution:\s*not allowed/i)
    assert.match(info.stdout, /extract for any purpose:\s*not allowed/i)
    const ownerInfo=await qpdfRun(['--json=2','--json-key=encrypt','--password=Owner-Secret!2026','input.pdf'],{'input.pdf':outBytes})
    assert.equal(JSON.parse(ownerInfo.stdout).encrypt.ownerpasswordmatched,true)
    assert.deepEqual(errs, [])
    await p.close()
  }

  // 2. Invoice Generator: SEPA/EPC QR decode + Save/Load business profile + Draft JSON
  if (selected(2)) {
    const p = await browser.newPage({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true })
    const errs = []
    p.on('pageerror', e => errs.push(e.message))
    await p.goto(new URL('tools/invoice-generator/', home).href, { waitUntil: 'networkidle' })
    await p.addScriptTag({ path: require.resolve('jsqr') })
    await p.locator('#load-sample').click()
    await p.locator('[name="currency"]').selectOption('EUR')
    await p.locator('[name="qrMode"]').selectOption('sepa')
    await p.locator('[name="sepaIban"]').fill('NL91ABNA0417164300')
    await p.locator('[name="sepaBic"]').fill('ABNANL2A')
    await p.locator('#pv-qr-label', { hasText: 'SEPA / EPC Transfer' }).waitFor()
    // Decode SEPA QR directly from preview canvas
    const sepaDecoded = await p.evaluate(() => {
      const c = document.getElementById('pv-qr')
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height)
      return window.jsQR(d.data, d.width, d.height)?.data || ''
    })
    assert.ok(sepaDecoded.startsWith('BCD\n002\n1\nSCT\nABNANL2A\nStudio North Design\nNL91ABNA0417164300\nEUR'), sepaDecoded)
    assert.ok(sepaDecoded.includes('INV-2026-042'))

    // Save draft JSON & reload it after reset
    const dlDraft = p.waitForEvent('download')
    await p.locator('#save-draft').click()
    const draftPath = await (await dlDraft).path()
    const draftBuf = await readFile(draftPath)

    // Save business profile -> reload page -> sender pre-filled and invoice # incremented to INV-2026-043
    await p.locator('#save-profile').click()
    await p.locator('#clear-profile').waitFor({ state: 'visible' })
    await p.reload({ waitUntil: 'networkidle' })
    assert.equal(await p.locator('[name="fromName"]').inputValue(), 'Studio North Design')
    assert.equal(await p.locator('[name="number"]').inputValue(), 'INV-2026-043')
    await p.locator('#clear-profile').click()
    await p.locator('#clear-profile').waitFor({ state: 'hidden' })

    // Load draft JSON restores original invoice
    await p.locator('#load-draft').setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: draftBuf })
    await p.waitForFunction(() => document.querySelector('[name="number"]').value === 'INV-2026-042')
    assert.equal(await p.locator('[name="toName"]').inputValue(), 'Boreal Coffee Roasters')
    assert.deepEqual(errs, [])
    await p.close()
  }

  // 3. Background Remover: Refine Mask brush (Erase + Reset) + Copy PNG button
  if (selected(3)) {
    const p = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
    const errs = []
    p.on('pageerror', e => errs.push(e.message))
    await p.goto(new URL('tools/background-remover/', home).href, { waitUntil: 'networkidle' })
    const b64 = await p.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 400
      const g = c.getContext('2d'); g.fillStyle = '#4e79a7'; g.fillRect(0, 0, 400, 400)
      g.fillStyle = '#e5b899'; g.beginPath(); g.ellipse(200, 170, 80, 100, 0, 0, Math.PI * 2); g.fill()
      g.fillStyle = '#222'; g.beginPath(); g.ellipse(200, 360, 140, 90, 0, 0, Math.PI * 2); g.fill()
      return c.toDataURL('image/png').split(',')[1]
    })
    await p.locator('#file').setInputFiles({ name: 'face.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') })
    await p.locator('#run').click()
    await p.locator('#refine-bar').waitFor({ state: 'visible', timeout: 60000 })
    await p.locator('#copy-png').waitFor({ state: 'visible' })
    assert.equal(await p.locator('#copy-png').isDisabled(), false)
    await p.locator('#brush-erase').click()
    const box = await p.locator('#preview').boundingBox()
    await p.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5)
    await p.mouse.down()
    await p.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5)
    await p.mouse.up()
    await p.locator('#brush-reset').waitFor({ state: 'visible' })
    await p.locator('#brush-reset').click()
    await p.locator('#brush-reset').waitFor({ state: 'hidden' })
    assert.deepEqual(errs, [])
    await p.close()
  }

  // 4. Passport Photo Maker: Auto-frame head + 300 DPI Kiosk JPG print sheet
  if (selected(4)) {
    const p = await browser.newPage({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true })
    const errs = []
    p.on('pageerror', e => errs.push(e.message))
    await p.goto(new URL('tools/passport-photo-maker/', home).href, { waitUntil: 'networkidle' })
    const b64 = await p.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 640; c.height = 800
      const g = c.getContext('2d'); g.fillStyle = '#5a84b0'; g.fillRect(0, 0, 640, 800)
      g.fillStyle = '#242938'; g.beginPath(); g.ellipse(320, 740, 210, 150, 0, 0, Math.PI * 2); g.fill()
      g.fillStyle = '#e5b899'; g.beginPath(); g.ellipse(320, 340, 118, 155, 0, 0, Math.PI * 2); g.fill()
      return c.toDataURL('image/png').split(',')[1]
    })
    await p.locator('#file').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') })
    await p.locator('#remove-bg').click()
    await p.locator('#auto-frame').waitFor({ state: 'visible', timeout: 60000 })
    await p.locator('#auto-frame').click()
    await p.locator('#status', { hasText: 'Auto-framed' }).waitFor()
    const dl = p.waitForEvent('download')
    await p.locator('#dl-sheet-jpg').click()
    const jpgFile = await dl
    assert.match(jpgFile.suggestedFilename(), /35x45mm-4x6-300dpi\.jpg$/)
    const jpgBuf = await readFile(await jpgFile.path())
    const dims = await p.evaluate(async b => {
      const img = new Image(); img.src = 'data:image/jpeg;base64,' + b; await img.decode()
      return { w: img.naturalWidth, h: img.naturalHeight }
    }, jpgBuf.toString('base64'))
    assert.deepEqual(dims, { w: 1800, h: 1200 })
    assert.deepEqual(errs, [])
    await p.close()
  }

  // 5. Batch Workspace: Unlock 3 password-protected PDFs in one queue
  if (selected(5)) {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    doc.addPage([300, 200]).drawText('Batch secret', { x: 20, y: 100, size: 14, font })
    const locked = (await encrypt(new Uint8Array(await doc.save()), { userPassword: 'BatchUnlock!2026', ownerPassword: 'Owner!2026' })).bytes
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    const errs = []
    p.on('pageerror', e => errs.push(e.message))
    await p.goto(new URL('tools/batch-workspace/', home).href, { waitUntil: 'networkidle' })
    const restricted=(await encrypt(new Uint8Array(await doc.save()),{userPassword:'BatchUnlock!2026',ownerPassword:'Separate-Owner!',permissions:{print:'none'}})).bytes
    await p.locator('#files').setInputFiles([
      { name: 's1.pdf', mimeType: 'application/pdf', buffer: Buffer.from(locked) },
      { name: 's2.pdf', mimeType: 'application/pdf', buffer: Buffer.from(locked) },
      { name: 's3.pdf', mimeType: 'application/pdf', buffer: Buffer.from(restricted) },
    ])
    await p.locator('#pdfAction').selectOption('unlock')
    assert.equal(await p.locator('#run').isDisabled(),true)
    await p.locator('#pass').fill('BatchUnlock!2026')
    await p.locator('#run').click()
    await p.locator('#status', { hasText: 'Finished. 2 ready, 1 failed' }).waitFor({ timeout: 60000 })
    assert.match(await p.locator('#queue li[data-state="Failed"]').innerText(),/owner password is required/i)
    await p.locator('#pass').fill('Separate-Owner!')
    await p.locator('#run').click()
    await p.locator('#status',{hasText:'Finished. 3 ready'}).waitFor()
    assert.deepEqual(errs, [])
    await p.close()
  }

  // 6. Desktop dashboard capability chips + badge search
  if (selected(6)) {
    const { preview } = await import('vite')
    const srv = await preview({ configFile: false, build: { outDir: path.resolve('desktop-dist') }, preview: { host: '127.0.0.1', port: 0, open: false }, logLevel: 'error' })
    try {
      const url = 'http://127.0.0.1:' + srv.httpServer.address().port + '/'
      const p = await browser.newPage({ viewport: { width: 1280, height: 900 } })
      const errs = []
      p.on('pageerror', e => errs.push(e.message))
      await p.goto(url, { waitUntil: 'networkidle' })
      const chipCount = await p.locator('.hk-card-chip').count()
      assert.ok(chipCount >= 20, 'Desktop dashboard renders capability chips: ' + chipCount)
      await p.locator('#tool-search').fill('Payment QR')
      assert.equal(await p.locator('.hk-card').count(), 1)
      assert.ok((await p.locator('.hk-card h3').textContent()).includes('Invoice'))
      assert.deepEqual(errs, [])
      await p.close()
    } finally {
      await srv.httpServer.close()
    }
  }

  console.log('Passed upgrade sections: ' + (subset?.join(',') || '1–6'))
} finally {
  await browser.close()
}
