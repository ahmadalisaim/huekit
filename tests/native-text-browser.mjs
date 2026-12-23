import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium,webkit} from 'playwright'
import {PDFDocument} from 'pdf-lib'
import {makeFixture,inspectText} from './native-text.mjs'

const home=new URL(process.argv[2]||'http://127.0.0.1:5175/')
const launch=process.env.BROWSER_ENGINE==='webkit'?webkit.launch():chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
const browser=await launch, fixture=await makeFixture()
const file=(buffer,name='native-text.pdf')=>({name,mimeType:'application/pdf',buffer:Buffer.from(buffer)})

try{for(const width of [1280,390]){
 const ctx=await browser.newContext({viewport:{width,height:900},hasTouch:width<500})
 const page=await ctx.newPage();page.setDefaultTimeout(20000)
 const errors=[],bad=[];page.on('console',m=>{if(m.type()==='error')console.log(m.text())});page.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),r.url())});page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==home.origin||r.method()!=='GET'))bad.push(r.method()+' '+r.url())}); page.on('dialog',d=>d.accept())
 try{
  await page.goto(home.href);await page.locator('a[href="./tools/pdf-editor/"]').click();await page.waitForURL('**/tools/pdf-editor/')
  await page.waitForFunction(()=>typeof document.querySelector('#file')?.onchange==='function')
  await page.setInputFiles('#file',file(fixture))
  await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Ready'))
  const toolbar=page.locator('#native-text'), layer=page.locator('#native-layer'), input=page.locator('#native-input'), sheet=page.locator('#sheet')
  const invoke=async locator=>{
   const details=await locator.evaluate(e=>{const d=e.closest('details');return d&&!d.open?d.id:null})
   if(details)await page.locator('#'+details+' summary').click()
   await locator.click()
  }
  const matches=(needle)=>layer.getByRole('button',{name:new RegExp(needle,'i')})
  const enableNative=async()=>{
   if(await toolbar.getAttribute('aria-pressed')!=='true')await invoke(toolbar)
   await matches('REPEAT EXACT').first().waitFor()
  }
  await enableNative()
  const repeated=matches('REPEAT EXACT');assert.equal(await repeated.count(),2)
  const positions=await repeated.evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}}))
  const selectedIndex=positions[1].y>positions[0].y?1:0, chosen=repeated.nth(selectedIndex)
  const canvas=await sheet.boundingBox();const r=positions[selectedIndex]
  assert.ok(Math.abs((r.x-canvas.x)/canvas.width-52/612)<.04,JSON.stringify({r,canvas}))
  assert.ok(Math.abs((r.y-canvas.y)/canvas.height-(792-670-18)/792)<.04,JSON.stringify({r,canvas}))
  await chosen.scrollIntoViewIfNeeded()
  if(width<500)await chosen.tap();else await chosen.click()
  await input.waitFor()
  assert.equal(await input.inputValue(),'REPEAT EXACT');assert.equal(await input.evaluate(e=>e===document.activeElement),true)
  await input.fill('REVISED SOURCE')
  await input.press('Enter');await input.waitFor({state:'hidden'})
  await invoke(page.locator('#undo'))
  await enableNative();await page.waitForFunction(()=>[...document.querySelectorAll('#native-layer button')].filter(e=>e.getAttribute('aria-label')?.includes('REPEAT EXACT')).length===2);assert.equal(await matches('REPEAT EXACT').count(),2,'Undo restores original words.')
  await invoke(page.locator('#redo'))
  // Redo can leave the tool either active or idle; enable it if idle.
  if(await toolbar.getAttribute('aria-pressed')!=='true')await invoke(toolbar)
  await matches('REVISED SOURCE').waitFor()
  assert.equal(await matches('REPEAT EXACT').count(),1)
  await matches('REVISED SOURCE').click();await input.waitFor();assert.equal(await input.inputValue(),'REVISED SOURCE')
  await input.fill('CANCELLED TEXT');await input.press('Escape');await input.waitFor({state:'hidden'})
  await page.locator('#find-query').fill('REVISED SOURCE')
  await page.waitForFunction(()=>document.querySelector('#find-count').textContent==='1 of 1 matches')
  await page.locator('#find-query').fill('REPEAT EXACT')
  await page.waitForFunction(()=>document.querySelector('#find-count').textContent==='1 of 2 matches')
  await page.locator('#find-query').fill('')
  // New text still uses the separate Add Text placement action.
  await invoke(page.locator('#text'));const marks=page.locator('#marks')
  await marks.scrollIntoViewIfNeeded();const box=await marks.boundingBox()
  await marks.click({position:{x:box.width*.1,y:box.height*.65}})
  const inline=page.locator('#inline-text');await inline.waitFor();await inline.fill('ADDED SEPARATELY');await inline.press('Enter')
  const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('#export').click()])
  const content=await readFile(await dl.path()), extracted=await inspectText(content)
  const first=extracted[0].items.map(t=>t.str)
  assert.ok(first.includes('REVISED SOURCE'),JSON.stringify(first));assert.equal(first.filter(t=>t==='REPEAT EXACT').length,1)
  assert.ok(first.includes('UNCHANGED LABEL')&&first.includes('ADDED SEPARATELY'));assert.ok(!first.includes('CANCELLED TEXT'))
  assert.deepEqual(extracted[1].items.map(t=>t.str),['REPEAT EXACT','SECOND PAGE LABEL'])
  assert.ok(extracted[0].annotations.some(a=>a.url==='https://example.test/'))
  const native=await PDFDocument.load(content);assert.equal(native.getForm().getTextField('reference').getText(),'Keep form value')
  await page.locator('#file').setInputFiles(file(content,'reopened-edited.pdf'))
  await page.waitForFunction(()=>document.querySelector('#name').textContent==='reopened-edited.pdf'&&document.querySelector('#status').textContent.startsWith('Ready'))
  await page.locator('#find-query').fill('REVISED SOURCE')
  await page.waitForFunction(()=>document.querySelector('#find-count').textContent==='1 of 1 matches')
  assert.match(await page.locator('.find-result').first().textContent(),/REVISED SOURCE/i)
  await page.locator('#find-query').fill('REPEAT EXACT')
  await page.waitForFunction(()=>document.querySelector('#find-count').textContent==='1 of 2 matches')
  const blank=await PDFDocument.create();blank.addPage().drawRectangle({x:10,y:15,width:100,height:100})
  await page.locator('#file').setInputFiles(file(await blank.save(),'image-only.pdf'))
  await page.waitForFunction(()=>document.querySelector('#name').textContent==='image-only.pdf'&&document.querySelector('#status').textContent.startsWith('Ready'))
  if(!await toolbar.isDisabled())await invoke(toolbar)
  assert.equal(await layer.locator('button').count(),0,'No editable original text offered for an image-only document')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  assert.deepEqual(errors,[]);assert.deepEqual(bad,[]);console.log(width+'px: genuine native edit, exact selected instance, undo/redo/cancel, selectable export, added text, Find, and unsupported non-text document passed.')
 }catch(e){console.error('UI failure',width,page.url(),errors,bad,await page.locator('#status').textContent().catch(()=>''));throw e}finally{await ctx.close()}
}}finally{await browser.close()}








