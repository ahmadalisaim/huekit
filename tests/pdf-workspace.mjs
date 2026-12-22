import {chromium} from 'playwright'
import {PDFDocument,degrees} from 'pdf-lib'
import assert from 'node:assert/strict'
const home=process.argv[2]||'http://127.0.0.1:5175/'
const source=await PDFDocument.create()
const a=source.addPage([420,520]), b=source.addPage([420,520]), c=source.addPage([310,620])
for(const p of [a,b])p.drawText('Findable needle item',{x:80,y:410,size:19})
b.setRotation(degrees(90));c.drawText('Another multiword phrase',{x:45,y:500,size:16})
const fixture={name:'workspace-test.pdf',mimeType:'application/pdf',buffer:Buffer.from(await source.save())}
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{
 for(const width of [1280,433,320]){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<600})
  const errors=[],bad=[]
  page.on('pageerror',e=>errors.push(String(e)))
  page.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==new URL(home).origin||r.method()!=='GET'))bad.push(r.url())})
  await page.goto(new URL('tools/pdf-editor/',home).href)
  const old=page.locator('#studio');assert.equal(await old.isVisible(),false)
  await page.waitForFunction(()=>typeof document.querySelector('#file').onchange==='function')
  await page.setInputFiles('#file',fixture)
  await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Ready'))
  const count=async target=>page.waitForFunction(i=>document.querySelector('#counter').textContent===i,target)
  await page.click('#page-panel-toggle');await page.locator('.thumb').nth(2).waitFor()
  await page.locator('.thumb').nth(1).click();await count('2 / 3')
  if(width<600)assert.equal(await page.locator('#page-panel').isVisible(),false)
  else{
   await page.locator('.thumb[aria-current=true]').filter({hasText:'Page 2'}).waitFor()
   await page.locator('.thumb').nth(1).press('Alt+ArrowUp');await count('1 / 3')
   await page.click('#undo');await count('2 / 3')
   await page.click('#pages-dismiss')
  }
  await page.click('#find-toggle')
  const search=page.getByRole('searchbox',{name:'Search source text'})
  assert.equal(await search.evaluate(e=>document.activeElement===e),true)
  await search.fill('NEEDLE')
  await page.waitForFunction(()=>document.querySelector('#find-count').textContent==='1 of 2 matches')
  assert.equal(await page.locator('.find-result').count(),2)
  await page.locator('.find-result').first().click();await count('1 / 3')
  const highlight=page.locator('.find-hit.active')
  await highlight.waitFor()
  async function relative(){
   const [sheet,hit]=await Promise.all([page.locator('#sheet').boundingBox(),highlight.boundingBox()])
   assert.ok(sheet&&hit)
   assert.ok(hit.x>=sheet.x&&hit.y>=sheet.y&&hit.x+hit.width<=sheet.x+sheet.width+2&&hit.y+hit.height<=sheet.y+sheet.height+2)
   return {x:(hit.x-sheet.x)/sheet.width,y:(hit.y-sheet.y)/sheet.height,w:hit.width/sheet.width,h:hit.height/sheet.height}
  }
  const h=await relative();assert.ok(h.x>.27&&h.x<.50&&h.y>.16&&h.y<.24,JSON.stringify(h))
  if(width<600)await page.click('#find-toggle')
  await page.click('#find-next');await count('2 / 3')
  await page.waitForFunction(()=>document.querySelector('#find-layer').dataset.pageId==='2')
  await highlight.waitFor()
  const rotated=await relative();assert.ok(rotated.x>.74&&rotated.x<.86&&rotated.y>.26&&rotated.y<.5,JSON.stringify(rotated))
  if(width<600)await page.click('#find-toggle')
  const previousScale=await page.locator('#find-layer').getAttribute('data-scale')
  await page.click('#plus');await page.waitForFunction(s=>{const layer=document.querySelector('#find-layer');return layer.dataset.scale&&layer.dataset.scale!==s&&layer.querySelector('.find-hit.active')},previousScale)
  const zoomed=await relative();assert.ok(Math.abs(rotated.x-zoomed.x)<.02&&Math.abs(rotated.y-zoomed.y)<.02)
  await search.fill('no-such-index-term');await page.waitForFunction(()=>document.querySelector('#find-count').textContent==='No matches')
  assert.equal(await highlight.count(),0)
  await search.press('Escape');assert.equal(await page.locator('#find-panel').isVisible(),false);assert.equal(await page.locator('#find-toggle').evaluate(e=>e===document.activeElement),true)
  await page.click('#minus');await page.click('#text')
  const canvas=page.locator('#marks');await canvas.scrollIntoViewIfNeeded();const box=await canvas.boundingBox()
  await canvas.click({position:{x:box.width*.24,y:box.height*.38}})
  const inline=page.locator('#inline-text'),floating=page.locator('#object-tools')
  assert.equal(await inline.evaluate(e=>document.activeElement===e),true);assert.equal(await floating.isVisible(),false)
  await inline.fill('Floating note');await inline.press('Enter');await floating.waitFor()
  const f=await floating.boundingBox(),mark=await canvas.boundingBox()
  assert.ok(f.x>=0&&f.x+f.width<=width+1&&f.y>=0&&f.y+f.height<=901)
  assert.ok(Math.abs(f.x-(mark.x+mark.width*.24))<40,'Floating tools stay next to the selected mark')
  await floating.getByRole('button',{name:'Duplicate'}).click();await floating.waitFor()
  await page.click('#undo')
  if(width>=600){const target=await canvas.boundingBox();await canvas.click({button:'right',position:{x:target.width*.24+4,y:target.height*.38+4}});const menu=page.getByRole('menu',{name:'Added item actions'});assert.deepEqual(await menu.getByRole('menuitem').allTextContents(),['Delete']);await page.keyboard.press('Escape')}
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  assert.deepEqual(errors,[]);assert.deepEqual(bad,[]);await page.close();console.log(width+'px: thumbnail navigation, find count/jump, rotated/zoomed source highlights, idle/mobile and privacy passed')
 }
} finally {await browser.close()}
