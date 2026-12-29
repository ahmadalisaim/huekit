// End-to-end test for Unlock PDF: unprotected detection, wrong-password rejection,
// AES-256 user-password decryption, owner-restrictions removal, dropzone, PDF Editor handoff,
// and responsive light/dark checks.
// Usage: BROWSER_CHANNEL=chrome node tests/unlock-pdf.mjs [http://127.0.0.1:5173/]
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { getDocument as readIndependent } from 'pdfjs-dist/legacy/build/pdf.mjs'
async function checkPages(bytes, password) {
  const task = readIndependent({ data: new Uint8Array(bytes), password, useSystemFonts: true })
  try {
    const doc = await task.promise
    assert.equal(doc.numPages, 2)
    for (let i=1; i<=2; i++) {
      const text = await (await doc.getPage(i)).getTextContent()
      assert.equal(text.items.map(x=>x.str||'').join('').trim(), 'Secret statement page '+i)
    }
  } finally { await task.destroy() }
}
import { encrypt, run } from '../public/protect-pdf/index.js'

const home = new URL(process.argv[2] || process.env.HUEKIT_TEST_URL || 'http://127.0.0.1:5173/')
const target = new URL('tools/unlock-pdf/', home)

// Build fixtures locally using pdf-lib + bundled QPDF
const plainDoc = await PDFDocument.create()
const font = await plainDoc.embedFont(StandardFonts.Helvetica)
plainDoc.addPage([400, 300]).drawText('Secret statement page 1', { x: 40, y: 200, size: 16, font })
plainDoc.addPage([400, 300]).drawText('Secret statement page 2', { x: 40, y: 200, size: 16, font })
const plainBytes = new Uint8Array(await plainDoc.save())

const PASS = 'HueKit-Unlock-2026!'
const lockedRes = await encrypt(plainBytes, { userPassword: PASS, ownerPassword: 'Owner-Secret-2026!' })
const lockedBytes = lockedRes.bytes
await assert.rejects(checkPages(lockedBytes), e => e.name === 'PasswordException')
await assert.rejects(checkPages(lockedBytes, 'wrong-password-123'), e => e.name === 'PasswordException')
await checkPages(lockedBytes, PASS)

const ownerOnlyRes = await encrypt(plainBytes, {
  userPassword: '',
  ownerPassword: 'Owner-Restrictions-2026!',
  permissions: { print: 'none', modify: 'none', extract: false },
})
const ownerOnlyBytes = ownerOnlyRes.bytes

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })
  const errors = []
  const requests = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', r => requests.push(r.url()))

  await page.goto(target.href, { waitUntil: 'networkidle' })

  // 1. Plain unprotected PDF -> detected as already unlocked, button stays disabled
  await page.locator('#file').setInputFiles({ name: 'plain.pdf', mimeType: 'application/pdf', buffer: Buffer.from(plainBytes) })
  await page.locator('#lock-state').filter({ hasText: 'Not password-protected' }).waitFor({ timeout: 30000 })
  assert.equal(await page.locator('#run').isDisabled(), true)

  // 2. Dropzone drag-over highlight
  await page.evaluate(() => {
    const z = document.querySelector('#drop')
    const dt = new DataTransfer()
    dt.items.add(new File(['%PDF-1.7'], 'drag.pdf', { type: 'application/pdf' }))
    z.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })
  assert.equal(await page.locator('#drop').evaluate(z => z.classList.contains('over')), true)
  await page.evaluate(() => document.querySelector('#drop').dispatchEvent(new DragEvent('dragleave', { bubbles: true })))

  // 3. User-password-protected PDF: wrong password rejected, right password succeeds
  await page.locator('#file').setInputFiles({ name: 'statement.pdf', mimeType: 'application/pdf', buffer: Buffer.from(lockedBytes) })
  await page.locator('#lock-state').filter({ hasText: 'Password required to open' }).waitFor({ timeout: 30000 })

  await page.locator('#pass').fill('wrong-password-123')
  await page.locator('#run').click()
  await page.locator('#status').filter({ hasText: 'Incorrect password' }).waitFor({ timeout: 30000 })
  assert.equal(await page.locator('#result').isHidden(), true)
  assert.equal(await page.locator('#pass').inputValue(), '', 'Password cleared after failed attempt')

  await page.locator('#pass').fill(PASS)
  await page.locator('#run').click()
  await page.locator('#result').waitFor({ state: 'visible', timeout: 30000 })
  assert.equal(await page.locator('#pass').inputValue(), '', 'Password cleared after successful decrypt')

  const dl = page.waitForEvent('download')
  await page.locator('#download').click()
  const file = await dl
  assert.equal(file.suggestedFilename(), 'statement-unlocked.pdf')
  const unlockedBuf = await readFile(await file.path())

  // Confirm unlocked PDF is truly unencrypted and readable with 2 pages
  const probe = await run(['--is-encrypted', 'input.pdf'], { 'input.pdf': new Uint8Array(unlockedBuf) })
  assert.notEqual(probe.exitCode, 0, 'Unlocked PDF must not be encrypted')
  await checkPages(unlockedBuf)
  const parsed = await PDFDocument.load(unlockedBuf)
  assert.equal(parsed.getPageCount(), 2)

  // 4. Handoff shelf: open unlocked PDF directly in PDF Editor from memory
  const shelf = page.locator('#handoff .hk-result-shelf')
  await shelf.locator('.hk-result-pill', { hasText: 'PDF Editor' }).click()
  await page.locator('dialog.wf-stage .wf-bar [role=status]', { hasText: 'Opened from Unlock PDF' }).waitFor({ timeout: 60000 })
  await page.frameLocator('dialog.wf-stage iframe').locator('canvas').first().waitFor({ timeout: 60000 })
  await page.locator('dialog.wf-stage .wf-bar button').click()
  const leave = page.locator('dialog.wf-leave')
  if (await leave.isVisible().catch(() => false)) await leave.getByRole('button', { name: 'Continue anyway' }).click()
  await page.locator('dialog.wf-stage').waitFor({ state: 'detached' })

  // 5. Restrictions-only PDF requires its nonempty verified owner password.
  await page.locator('#file').setInputFiles({ name: 'restricted.pdf', mimeType: 'application/pdf', buffer: Buffer.from(ownerOnlyBytes) })
  await page.locator('#lock-state').filter({ hasText: 'permission restrictions' }).waitFor({ timeout: 30000 })
  assert.equal(await page.locator('#run').isDisabled(), true)
  await page.locator('#pass').fill('wrong-owner')
  await page.locator('#run').click()
  await page.locator('#status').filter({ hasText: 'Incorrect password' }).waitFor()
  assert.equal(await page.locator('#result').isHidden(), true)
  await page.locator('#pass').fill('Owner-Restrictions-2026!')
  await page.locator('#run').click()
  await page.locator('#result').waitFor({ state: 'visible', timeout: 30000 })
  const dl2 = page.waitForEvent('download')
  await page.locator('#download').click()
  const file2 = await dl2
  assert.equal(file2.suggestedFilename(), 'restricted-unlocked.pdf')
  const probe2 = await run(['--is-encrypted', 'input.pdf'], { 'input.pdf': new Uint8Array(await readFile(await file2.path())) })
  assert.notEqual(probe2.exitCode, 0)

  // A correct opening password is not an owner credential on a restricted PDF.
  const mixed = await encrypt(plainBytes, {
    userPassword: 'Opening-Only', ownerPassword: 'Document-Owner',
    permissions: { print: 'none', extract: false }
  })
  await page.locator('#file').setInputFiles({ name: 'mixed.pdf', mimeType:'application/pdf', buffer:Buffer.from(mixed.bytes) })
  await page.locator('#lock-state').filter({hasText:'Password required to open'}).waitFor()
  await page.locator('#pass').fill('Opening-Only')
  await page.locator('#run').click()
  await page.locator('#status').filter({hasText:'owner password is required'}).waitFor()
  assert.equal(await page.locator('#result').isHidden(), true)
  await page.locator('#pass').fill('Document-Owner')
  await page.locator('#run').click()
  await page.locator('#result').waitFor({state:'visible'})
  assert.deepEqual(errors, [])
  assert.ok(requests.every(u => u.startsWith(home.origin + '/') || u.startsWith('data:') || u.startsWith('blob:')))
  await page.close()

  // 6. Responsive light/dark zero overflow
  for (const [width, dark] of [[320, false], [390, true], [1280, true]]) {
    const p = await browser.newPage({ viewport: { width, height: 800 } })
    const errs = []
    p.on('pageerror', e => errs.push(e.message))
    await p.addInitScript(d => { try { localStorage.setItem('theme', d ? 'dark' : '') } catch {} }, dark)
    await p.goto(target.href, { waitUntil: 'networkidle' })
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow at ' + width)
    assert.equal(await p.evaluate(() => document.documentElement.classList.contains('dark')), dark)
    assert.deepEqual(errs, [])
    await p.close()
  }

  console.log('Unlock PDF: plain detection, wrong-password rejection, AES-256 unlock, owner-restrictions unlock, dropzone, PDF Editor handoff, and responsive light/dark checks passed')
} finally {
  await browser.close()
}
