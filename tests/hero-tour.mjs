import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import {preview} from 'vite'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {tmpdir} from 'node:os'
import path from 'node:path'
const remote=process.argv[2], server=remote?null:await preview({preview:{port:0,host:'127.0.0.1'}})
const home=remote||'http://127.0.0.1:'+server.httpServer.address().port+'/'
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try {
 for(const width of [320,390,1280]){
  const page=await browser.newPage({viewport:{width,height:width===1280?900:844}})
  const errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.goto(home);await page.locator('.tour-nav:visible').waitFor()
  await page.evaluate(()=>document.fonts.ready)
  const theme=page.locator('#theme')
  await page.getByRole('button',{name:'Switch to dark mode'}).click();await page.reload()
  await page.getByRole('button',{name:'Switch to light mode'}).waitFor()
  assert.equal(await page.locator('body').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(23, 21, 32)')
  assert.equal(await page.locator('.card').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(33, 30, 44)')
  assert.ok(await theme.locator('.sun').isVisible())
  const box=await theme.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width)
  await page.screenshot({path:path.join(tmpdir(),'huekit-dark-'+width+'.png')})
  await page.locator('.dots button').nth(4).click()
  assert.ok(await page.locator('.scene-3').isVisible())
  await page.locator('.dots button').first().click()
  await theme.click();await page.reload()
  assert.ok(await page.getByRole('button',{name:'Switch to dark mode'}).isVisible())
  assert.ok(await theme.locator('.moon').isVisible())
  await page.clock.install()
  const dots=page.locator('.dots button'), current=page.locator('.slide:not([inert])')
  assert.equal(await dots.count(),5)
  assert.ok(await page.locator('.scene-intro svg').isVisible())
  assert.deepEqual(await page.locator('.stage-label').allTextContents(),['HuePDF','PDF Editor','Document Scanner','Reduce PDF Size'])
  assert.equal(await page.locator('.tour').evaluate(e=>getComputedStyle(e).display),'block')
  assert.equal((await page.locator('#headline').innerText()).replace(/\s+/g,' '),'Small tools. Real work.')
  const staticBox=await page.locator('.hero-copy').boundingBox()
  assert.equal(await page.locator('.tour-count,.motion').count(),0)
  const tourBox=await page.locator('.tour').boundingBox(), navBox=await dots.first().boundingBox()
  assert.ok(navBox.y>=tourBox.y && navBox.y+navBox.height<=tourBox.y+tourBox.height)
  await page.mouse.move(0,0)
  // Arm the timer again after the test clock replaces the browser timers.
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  await page.clock.fastForward(6100);assert.equal(await current.getAttribute('data-slide'),'1')
  await dots.nth(1).click();await page.clock.fastForward(6100);assert.equal(await current.getAttribute('data-slide'),'2')
  await dots.nth(1).press('End');assert.equal(await current.getAttribute('data-slide'),'4')
  for(let i=0;i<5;i++){await dots.nth(i).click();assert.equal(await current.getAttribute('data-slide'),String(i));assert.deepEqual(await page.locator('.hero-copy').boundingBox(),staticBox);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))}
  await page.getByLabel('Show HuePDF',{exact:true}).click()
  const swatch=page.getByRole('button',{name:'Teal',exact:true});await swatch.click()
  assert.equal(await page.locator('.art').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(9, 111, 103)')
  await page.locator('body').click({position:{x:1,y:1}});await page.evaluate(()=>scrollTo(0,0))
  await page.screenshot({path:path.join(tmpdir(),'huekit-hero-'+width+'.png')})
  await page.emulateMedia({reducedMotion:'reduce'});await page.reload();await page.locator('.dots:visible').waitFor();await page.clock.fastForward(12500);assert.equal(await current.getAttribute('data-slide'),'0')
  assert.deepEqual(errors,[]);await page.close()
 }
 console.log('Static hero, preview autoplay, dots, keyboard, reduced motion, palette and mobile checks passed: '+home)
 if(!remote){console.log((await promisify(execFile)(process.execPath,['tests/hub.mjs',home])).stdout)}
}finally{await browser.close();if(server)await new Promise(r=>server.httpServer.close(r))}
