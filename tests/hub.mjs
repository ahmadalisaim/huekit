import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const home = process.argv[2] || 'http://127.0.0.1:5173/'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
try {
  for (const width of [320, 390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 490 } })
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
    await page.evaluate(() => document.fonts.ready)
    const geometry = () => page.evaluate(() => {
      const footer = document.querySelector('footer')
      const box = footer.getBoundingClientRect()
      const main = document.querySelector('main').getBoundingClientRect()
      return { top: box.top, bottom: box.bottom, mainBottom: main.bottom, height: innerHeight,
        docHeight: document.documentElement.scrollHeight, position: getComputedStyle(footer).position }
    })
    const checkFooter = async short => {
      const g = await geometry()
      assert.equal(g.position, 'static')
      assert.ok(g.top >= g.mainBottom - 1, 'Footer does not overlap main content')
      if (short) {
        assert.ok(Math.abs(g.bottom - g.height) <= 1, 'Short page footer meets the viewport bottom')
        assert.ok(g.docHeight <= g.height + 1, 'Short page does not introduce scroll')
      } else {
        assert.ok(g.bottom > g.height, 'Footer remains below the fold on long pages')
        assert.ok(Math.abs(g.bottom - g.docHeight) <= 1, 'Long page footer is in normal flow')
      }
    }
    assert.equal(await page.locator('#tool-grid a').count(),11)
    for(const [category,count] of [['Images',2],['Utilities',1],['PDF',8],['All',11]]){await page.getByRole('button',{name:category,exact:true}).click();assert.equal(await page.locator('#tool-grid a').count(),count)}
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
    await checkFooter(false)
    const originalCard = await card.boundingBox()
    // Size a genuinely short-content viewport even as the directory gains tools.
    const tallHeight = Math.max(1800, await page.evaluate(() => document.documentElement.scrollHeight + 200))
    await page.setViewportSize({ width, height: tallHeight })
    await checkFooter(true)
    assert.deepEqual(await card.boundingBox(), originalCard, 'Extra height does not move tool cards')
    const search = page.getByRole('searchbox', { name: 'Search tools' })
    const searchBox = await search.boundingBox()
    const heading = await page.locator('#catalog-heading').boundingBox()
    const grid = await page.locator('#tool-grid').boundingBox()
    assert.ok(searchBox.y >= 0 && searchBox.y + searchBox.height <= grid.y)
    assert.ok(Math.abs(searchBox.x + searchBox.width - grid.x - grid.width) <= 1, 'Search aligns with the tool grid right edge')
    if (width <= 700) {
      assert.ok(Math.abs(searchBox.x - grid.x) <= 1, 'Mobile search spans the card width')
      assert.ok(searchBox.y >= heading.y + heading.height)
    } else {
      assert.ok(searchBox.y < heading.y + heading.height, 'Desktop search shares the heading row')
    }
    await search.fill('colour')
    assert.equal(await card.count(), 1)
    await page.getByRole('button', { name: 'PDF', exact: true }).click()
    await search.fill('not a real tool')
    await page.getByRole('heading', { name: 'No matching tools' }).waitFor()
    assert.equal(await card.count(), 0)
    await checkFooter(true)
    await page.setViewportSize({ width, height: 490 })
    await checkFooter(false)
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
