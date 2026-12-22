import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const home = process.argv[2] || 'http://127.0.0.1:5173/'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
try {
  for (const width of [320, 390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 850 } })
    page.setDefaultTimeout(15000)
    const errors = []
    const requests = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => requests.push({url: request.url(), method: request.method()}))
    await page.goto(home)
    const card = page.locator('#tool-grid').getByRole('link', { name: /HuePDF/ })
    await card.waitFor()
    assert.equal(await page.title(), 'HueKit | Browser tools')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const search = page.getByRole('searchbox', { name: 'Search tools' })
    await search.fill('colour')
    assert.equal(await card.count(), 1)
    await page.getByRole('button', { name: 'PDF', exact: true }).click()
    await search.fill('not a real tool')
    await page.getByRole('heading', { name: 'No matching tools' }).waitFor()
    assert.equal(await card.count(), 0)
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await card.waitFor()
    assert.equal(await search.inputValue(), '')
    await card.click()
    assert.equal(page.url(), new URL('tools/hue-pdf/', home).href)
    await page.getByRole('heading', { name: 'PDF Color Editor' }).waitFor()
    await page.waitForFunction(() => typeof document.querySelector('#sample')?.onclick === 'function')
    await page.getByRole('button', { name: 'Try a sample PDF' }).click()
    await page.waitForFunction(() => document.querySelector('#counter').textContent.trim() === '1 / 3')
    assert.ok(await page.getByRole('button', { name: 'Download PDF' }).isEnabled())
    await page.getByRole('link', { name: /All HueKit tools/ }).click()
    await card.waitFor()
    assert.equal(page.url(), home)
    const origin = new URL(home).origin
    assert.deepEqual(requests.filter(({url,method}) => /^https?:/.test(url) && (new URL(url).origin !== origin || !['GET','HEAD'].includes(method))), [])
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log('Hub navigation, search, mobile, and private PDF sample passed at 320, 390, and 1280 px')
} finally {
  await browser.close()
}
