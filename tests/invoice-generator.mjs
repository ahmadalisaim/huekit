// End-to-end test for Invoice & Receipt PDF Generator: totals math, live preview,
// logo embedding, vector Payment QR decoding, Receipt PAID mode, multi-page overflow,
// Unicode / INR rendering, PDF Editor handoff, and responsive light/dark checks.
// Usage: BROWSER_CHANNEL=chrome node tests/invoice-generator.mjs [http://127.0.0.1:5173/]
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { chromium } from 'playwright'
import { PDFDocument } from 'pdf-lib'
import { computeTotals, formatMoney } from '../tools/invoice-generator/pdf.js'

const require = createRequire(import.meta.url)
const home = new URL(process.argv[2] || process.env.HUEKIT_TEST_URL || 'http://127.0.0.1:5173/')
const target = new URL('tools/invoice-generator/', home)

// Unit checks on math & formatting
{
  const t = computeTotals({
    items: [{ description: 'Design', qty: 2, rate: 500 }, { description: 'Hosting', qty: 1, rate: 100 }],
    discount: 10,
    discountType: 'percent',
    taxRate: 21,
    shipping: 15,
  })
  assert.equal(t.subtotal, 1100)
  assert.equal(t.discountAmount, 110)
  assert.equal(t.taxAmount, 207.9)
  assert.equal(t.total, 1212.9)
  assert.equal(formatMoney(1212.9, 'EUR'), '€1,212.90')
  assert.equal(formatMoney(5000, 'JPY'), '¥5,000')
  assert.equal(formatMoney(250, 'INR'), '₹250.00')
}

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 960 }, acceptDownloads: true })
  const errors = []
  const requests = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', r => requests.push(r.url()))

  await page.goto(target.href, { waitUntil: 'networkidle' })
  await page.addScriptTag({ path: require.resolve('jsqr') })

  // Helper to inspect PDF text and decode QR via pdf.js in the page
  await page.evaluate(async base => {
    const lib = await import(base + 'node_modules/pdfjs-dist/build/pdf.min.mjs')
    lib.GlobalWorkerOptions.workerSrc = base + 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'
    window.inspectInvoicePdf = async b64 => {
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
      const doc = await lib.getDocument({ data: bytes }).promise
      let fullText = ''
      let qrText = null
      for (let i = 1; i <= doc.numPages; i++) {
        const pg = await doc.getPage(i)
        const tc = await pg.getTextContent()
        fullText += ' ' + tc.items.map(it => it.str).join(' ')
        if (i === doc.numPages) {
          const vp = pg.getViewport({ scale: 2.5 })
          const c = document.createElement('canvas')
          c.width = vp.width
          c.height = vp.height
          await pg.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: vp }).promise
          const g = c.getContext('2d')
          // Scan bottom-left region where payment QR lives
          const d = g.getImageData(0, Math.round(c.height * 0.35), Math.round(c.width * 0.55), Math.round(c.height * 0.65))
          qrText = window.jsQR(d.data, d.width, d.height)?.data ?? null
        }
      }
      return { numPages: doc.numPages, text: fullText, qrText }
    }
  }, home.href)

  // 1. Load sample, add a logo PNG, verify live totals and download Invoice PDF
  await page.locator('#load-sample').click()
  const previewTotal = await page.locator('#pv-grand-val').textContent()
  assert.match(previewTotal, /^€[\d,]+\.\d{2}$/)

  // Create a tiny PNG logo in browser and upload it
  const logoB64 = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 96; c.height = 36
    const g = c.getContext('2d')
    g.fillStyle = '#5c3cc4'; g.fillRect(0, 0, 96, 36)
    g.fillStyle = '#ffffff'; g.font = 'bold 18px sans-serif'; g.fillText('SN', 34, 24)
    return c.toDataURL('image/png').split(',')[1]
  })
  await page.locator('#logo-file').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(logoB64, 'base64'),
  })
  await page.locator('#pv-logo').waitFor({ state: 'visible' })

  const dl1 = page.waitForEvent('download')
  await page.locator('#download-pdf').click()
  const f1 = await dl1
  assert.equal(f1.suggestedFilename(), 'invoice-INV-2026-042.pdf')
  const buf1 = await readFile(await f1.path())
  const info1 = await page.evaluate(b64 => window.inspectInvoicePdf(b64), buf1.toString('base64'))
  assert.equal(info1.numPages, 1)
  assert.ok(info1.text.includes('INV-2026-042'), 'Invoice number in PDF text')
  assert.ok(info1.text.includes('Studio North Design'), 'Sender in PDF text')
  assert.ok(info1.text.includes('Boreal Coffee Roasters'), 'Client in PDF text')
  assert.equal(info1.qrText, 'https://pay.example.com/inv-2026-042', 'Embedded Payment QR decodes cleanly')

  // SEPA requires explicitly supplied valid payment details and a positive EUR invoice.
  await page.locator('[name="qrMode"]').selectOption('sepa')
  assert.equal(await page.locator('[name="sepaIban"]').inputValue(), '')
  assert.ok(await page.locator('#download-pdf').isDisabled())
  assert.ok(await page.locator('#pv-qr-wrap').isHidden())
  // Synthetic bank identifier and valid checksum; no actual transfer is attempted.
  await page.locator('[name="sepaIban"]').fill('NL00TEST0000000000')
  await page.locator('[name="sepaBic"]').fill('TESTNL2A')
  await page.locator('#sepa-validation').filter({ hasText: 'checksum' }).waitFor()
  // Checksum below is synthetic.
  // Calculate the fixture checksum, rather than relying on any published account.
  const digits = 'TEST0000000000NL00'.replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55))
  const iban = 'NL' + String(98n - BigInt(digits) % 97n).padStart(2, '0') + 'TEST0000000000'
  await page.locator('[name="sepaIban"]').fill(iban)
  const qrText = await page.evaluate(() => {
    const c = document.getElementById('pv-qr')
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height)
    return window.jsQR(d.data, d.width, d.height)?.data
  })
  assert.ok(qrText?.startsWith('BCD\n002\n1\nSCT\nTESTNL2A\nStudio North Design\n' + iban + '\nEUR'))
  await page.locator('[name="currency"]').selectOption('USD')
  assert.ok(await page.locator('#download-pdf').isDisabled())
  assert.ok(await page.locator('#pv-qr-wrap').isHidden())
  await page.locator('[name="currency"]').selectOption('EUR')
  assert.ok(await page.locator('#download-pdf').isEnabled())
  const sepaDl = page.waitForEvent('download')
  await page.locator('#download-pdf').click()
  const sepaPdf = await readFile(await (await sepaDl).path())
  const sepaInfo = await page.evaluate(b64 => window.inspectInvoicePdf(b64), sepaPdf.toString('base64'))
  assert.equal(sepaInfo.qrText, qrText)

  // Profile and draft are local, preserve the current sender and invoice number.
  await page.locator('#save-profile').click()
  const draftDl = page.waitForEvent('download')
  await page.locator('#save-draft').click()
  const draftBuffer = await readFile(await (await draftDl).path())
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await page.locator('[name="fromName"]').inputValue(), 'Studio North Design')
  assert.equal(await page.locator('[name="number"]').inputValue(), 'INV-2026-043')
  await page.locator('#clear-profile').click()
  await page.locator('#logo-clear').click()
  assert.ok(await page.locator('#pv-logo').isHidden())
  await page.locator('#load-draft').setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: draftBuffer })
  await page.locator('[name="number"]').waitFor()
  await page.waitForFunction(() => document.querySelector('[name="number"]').value === 'INV-2026-042')
  assert.equal(await page.locator('[name="toName"]').inputValue(), 'Boreal Coffee Roasters')
  assert.ok(await page.locator('#pv-logo').isVisible())
  await page.locator('[name="qrMode"]').selectOption('link')

  // 2. Receipt mode + INR Unicode currency + PAID badge
  await page.locator('.seg label', { hasText: 'Receipt' }).click()
  assert.equal(await page.locator('#pv-title').textContent(), 'RECEIPT')
  assert.equal(await page.locator('#pv-paid').isVisible(), true)
  await page.locator('[name="currency"]').selectOption('INR')
  await page.locator('[name="fromName"]').fill('東京 Studio Café')
  const dl2 = page.waitForEvent('download')
  await page.locator('#download-pdf').click()
  const f2 = await dl2
  assert.match(f2.suggestedFilename(), /^receipt-RCP-2026-042\.pdf$/)
  const doc2 = await PDFDocument.load(await readFile(await f2.path()))
  assert.equal(doc2.getPageCount(), 1)

  // 3. Multi-page overflow (24 line items)
  for (let i = 0; i < 22; i++) await page.locator('#add-item').click()
  const dl3 = page.waitForEvent('download')
  await page.locator('#download-pdf').click()
  const f3 = await dl3
  const doc3 = await PDFDocument.load(await readFile(await f3.path()))
  assert.ok(doc3.getPageCount() >= 2, 'Many line items paginate across multiple pages')

  // 4. Handoff to PDF Editor from memory
  const shelf = page.locator('#handoff .hk-result-shelf')
  await shelf.locator('.hk-result-pill', { hasText: 'PDF Editor' }).click()
  await page.locator('dialog.wf-stage .wf-bar [role=status]', { hasText: 'Opened from Invoice & Receipt Generator' }).waitFor({ timeout: 60000 })
  await page.frameLocator('dialog.wf-stage iframe').locator('canvas').first().waitFor({ timeout: 60000 })
  await page.locator('dialog.wf-stage .wf-bar button').click()
  const leave = page.locator('dialog.wf-leave')
  if (await leave.isVisible().catch(() => false)) await leave.getByRole('button', { name: 'Continue anyway' }).click()
  await page.locator('dialog.wf-stage').waitFor({ state: 'detached' })

  assert.deepEqual(errors, [])
  assert.ok(requests.every(u => u.startsWith(home.origin + '/') || u.startsWith('data:') || u.startsWith('blob:')))
  await page.close()

  // 5. Responsive light/dark zero overflow
  for (const [width, dark] of [[320, false], [390, true], [1280, true]]) {
    const p = await browser.newPage({ viewport: { width, height: 800 } })
    const errs = []
    p.on('pageerror', e => errs.push(e.message))
    await p.addInitScript(d => { try { localStorage.setItem('theme', d ? 'dark' : '') } catch {} }, dark)
    await p.goto(target.href, { waitUntil: 'networkidle' })
    await p.locator('#load-sample').click()
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow at ' + width)
    assert.equal(await p.evaluate(() => document.documentElement.classList.contains('dark')), dark)
    assert.deepEqual(errs, [])
    await p.close()
  }

  console.log('Invoice & Receipt Generator: math, live preview, logo, vector Payment QR decode, Receipt PAID + Unicode/INR, multi-page PDF, PDF Editor handoff, and responsive light/dark checks passed')
} finally {
  await browser.close()
}
