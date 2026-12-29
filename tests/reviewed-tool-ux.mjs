// End-to-end checks for the reviewed Hub, Split, clipboard and document drop changes.
// The clipboard double confines test output to the temporary browser context.
import assert from 'node:assert/strict'
import {chromium,webkit} from 'playwright'
import {PDFDocument} from 'pdf-lib'
const base=new URL(process.argv[2]||'http://127.0.0.1:5173/')
const doc=await PDFDocument.create()
for(let i=1;i<=5;i++){const p=doc.addPage([230+i,340]);p.drawText('HueKit synthetic page '+i,{x:10,y:100,size:12})}
const bytes=[...await doc.save()]
for(const [engine,width] of [[chromium,1280],[webkit,390]]){
 const browser=await engine.launch(engine===chromium?{channel:process.env.BROWSER_CHANNEL||'msedge'}:{})
 try{
  const page=await browser.newPage({viewport:{width,height:800}}),errors=[],external=[]
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==base.origin)external.push(r.url())})
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{window.testCopiedText=t},write:async items=>{window.testCopiedType=(await items[0].getType('image/png')).type}}}))
  await page.goto(base.href);await page.locator('#tool-grid .card').first().waitFor();await page.keyboard.press('/');assert.equal(await page.locator('#tool-search').evaluate(el=>el===document.activeElement),true)
  await page.locator('#tool-search').fill('Every N');assert.deepEqual(await page.locator('#tool-grid h4').allTextContents(),['Split PDF'])
  await page.keyboard.press('Escape');await page.keyboard.press('Control+k');await page.locator('#cmd-input').fill('Every N');await page.keyboard.press('Enter');await page.waitForURL('**/tools/split-pdf/')
  await page.locator('#choose').waitFor();await page.waitForFunction(()=>typeof document.querySelector('#file').onchange==='function')
  await page.evaluate(b=>{const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(b)],'sample.pdf',{type:'application/pdf'}));const z=document.querySelector('#landing');z.dispatchEvent(new DragEvent('dragenter',{bubbles:true,cancelable:true,dataTransfer:dt}));if(!z.classList.contains('over'))throw Error('Missing drop highlight');z.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));if(z.classList.contains('over'))throw Error('Stale drop highlight')},bytes)
  await page.locator('#generate').waitFor();await page.locator('#sel-odd').click();assert.equal(await page.locator('#range').inputValue(),'1, 3, 5');await page.locator('#sel-even').click();assert.equal(await page.locator('#range').inputValue(),'2, 4')
  await page.locator('#mode').selectOption('every');await page.locator('#every').fill('2');await page.locator('#generate').click();await page.locator('#results').waitFor()
  const counts=await page.locator('#downloads a[download]').evaluateAll(async links=>Promise.all(links.map(async a=>[...new Uint8Array(await (await fetch(a.href)).arrayBuffer())])))
  assert.deepEqual(await Promise.all(counts.map(async b=>(await PDFDocument.load(new Uint8Array(b))).getPages().map(p=>p.getWidth()))),[[231,232],[233,234],[235]])
  await page.goto(new URL('tools/pdf-converter/',base).href);await page.locator('#file').setInputFiles({name:'sample.pdf',mimeType:'application/pdf',buffer:Buffer.from(bytes)});await page.locator('#format-toggle').click();await page.locator('[name=fmt][value=txt]').check();await page.locator('#run').click();await page.locator('#copy-text').click()
  await page.waitForFunction(()=>typeof window.testCopiedText==='string');assert.match(await page.evaluate(()=>window.testCopiedText),/HueKit synthetic page 5/)
  await page.goto(new URL('tools/qr-code-generator/',base).href);await page.locator('[name=url]').fill('https://example.com/qr');await page.getByText('Appearance & recovery',{exact:true}).click();await page.locator('[name=ink]').selectOption('Custom');await page.locator('[name=customInkHex]').fill('#ffffff');await page.locator('#contrast-hint.warn').waitFor();assert.equal(await page.locator('#copy-png').isDisabled(),true)
  await page.locator('[name=customInkHex]').fill('#273657');await page.locator('#copy-png').click();await page.waitForFunction(()=>window.testCopiedType==='image/png')
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log(engine.name(),width,'passed palette/badge search, drop, page groups, real PDF export, TXT/PNG clipboard and contrast validation')
 }finally{await browser.close()}
}



