import assert from 'node:assert/strict'
import {readFile,mkdir} from 'node:fs/promises'
import path from 'node:path'
import {chromium,webkit} from 'playwright'
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib'
import {unzipSync,strFromU8} from 'fflate'
const home=new URL(process.argv[2]||'http://127.0.0.1:5175/')
const browser=process.env.CONVERTER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{
 const draw=await browser.newPage()
 const pic=await draw.evaluate(()=>{const c=document.createElement('canvas');c.width=1000;c.height=560;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,c.width,c.height);x.fillStyle='black';x.font='bold 54px Arial';x.fillText('SCAN TEST INVOICE',70,110);x.font='44px Arial';x.fillText('Reference ALPHA 4821',70,210);x.fillText('Total amount 765',70,300);return c.toDataURL('image/png').split(',')[1]})
 await draw.close()
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),a=pdf.addPage([612,792])
 a.drawText('Native text and table',{font,size:22,x:42,y:700})
 for(let r=0;r<2;r++)for(let c=0;c<3;c++){const x=[42,110,220,340],y=590-r*26;a.drawRectangle({x:x[c],y,width:x[c+1]-x[c],height:26,borderWidth:.5,borderColor:rgb(.1,.1,.1)});a.drawText([['Ref','Product','Quantity'],['0001','Example','21']][r][c],{font,size:10,x:x[c]+5,y:y+9})}
 const b=pdf.addPage([612,792]);b.drawImage(await pdf.embedPng(Buffer.from(pic,'base64')),{x:40,y:350,width:532,height:298})
 const c=pdf.addPage([612,792]);c.drawRectangle({x:100,y:100,width:300,height:400,color:rgb(.2,.3,.8)})
 const file={name:'mixed-synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())}
 for(const width of (process.env.WORKSPACE_WIDTHS||'1280,390,320').split(',').map(Number)){
  const page=await browser.newPage({viewport:{width,height:820}}),errors=[],external=[]
  page.setDefaultTimeout(90000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==home.origin||r.method()!=='GET'))external.push([r.method(),r.url()])})
  let dl=0;page.on('download',()=>dl++)
  await page.goto(new URL('tools/pdf-converter/',home).href);await page.waitForFunction(()=>!document.querySelector('#file').disabled)
  await page.locator('#file').setInputFiles(file)
  await page.locator('#original-paper canvas').waitFor()
  const run=page.locator('#run'),downloadButton=page.locator('#preview-download')
  const pop=async(panel,toggle)=>{if(!await page.locator(panel).isVisible())await page.locator(toggle).click()}
  const settings=()=>pop('#settings-panel','#settings-toggle')
  const close=()=>page.keyboard.press('Escape')
  const bounds=async panel=>{const r=await page.locator(panel).boundingBox();assert.ok(r&&r.x>=-.5&&r.x+r.width<=width+.5,'popover fits viewport '+panel)}
  const convert=async()=>{const prior=dl;await close();await run.click();await page.waitForFunction(()=>!document.querySelector('#run').disabled);assert.equal(dl,prior);await downloadButton.waitFor({state:'visible'})}
  const download=async()=>{const event=page.waitForEvent('download');await downloadButton.click();return new Uint8Array(await readFile(await (await event).path()))}
  await settings();await bounds('#settings-panel');await page.getByText('Mixed text and scanned pages', {exact:false}).waitFor()
  await page.locator('#range').fill('1, 3');await convert()
  let out=unzipSync(await download());let xml=strFromU8(out['word/document.xml'])
  assert.match(xml,/Native text and table/);assert.match(xml,/<w:tbl>/);assert.equal((xml.match(/<w:sectPr>/g)||[]).length,2);assert.equal(Object.keys(out).filter(k=>k.startsWith('word/media/')).length,1)
  await pop('#queue-panel','#files-toggle');await bounds('#queue-panel');assert.match(await page.locator('#files').textContent(),/kept as pictures/);await close()
  assert.equal(await page.locator('.original-side').isVisible(),true);assert.equal(await page.locator('.converted-side').isVisible(),false);await page.locator('[data-preview=converted]').click();await page.locator('#converted-paper .word-grid').waitFor()
  await page.locator('#next-page').click();assert.match(await page.locator('#converted-paper').textContent(),/not included/)
  await page.locator('#next-page').click();await page.locator('#converted-paper img').waitFor({state:'visible'})
  await page.locator('#prev-page').click();await page.locator('#prev-page').click()
  await settings();await page.locator('#range').fill('2');assert.equal(await downloadButton.isVisible(),false)
  await page.locator('#ocr').check();await convert()
  out=unzipSync(await download());xml=strFromU8(out['word/document.xml'])
  assert.match(xml,/SCAN/);assert.match(xml,/4821/)
  await pop('#queue-panel','#files-toggle');assert.match(await page.locator('#files').textContent(),/recognized using English OCR/);await close()
  assert.match(await page.locator('#source-page').textContent(),/1 \/ 3/);assert.equal(await page.locator('.original-side').isVisible(),true);await page.locator('[data-preview=converted]').click();await page.locator('#converted-paper').getByText(/4821/).first().waitFor();assert.match(await page.locator('#source-page').textContent(),/2 \/ 3/);assert.match(await page.locator('#converted-paper').textContent(),/4821/)
  assert.equal(await page.locator('.original-side').isVisible(),false);await page.locator('[data-preview=original]').click();await page.locator('#original-paper canvas').waitFor();assert.match(await page.locator('#source-page').textContent(),/2 \/ 3/)
  if(width>=820){await page.locator('[data-preview=compare]').click();assert.ok(await page.locator('.original-side').isVisible());assert.ok(await page.locator('.converted-side').isVisible())}
  await page.locator('[data-preview=converted]').click()
  await page.locator('#theme').click();assert.ok(await page.locator('html').evaluate(e=>e.classList.contains('dark')))
  await settings();await bounds('#settings-panel');await close()
  if(process.env.WORKSPACE_ARTIFACTS){await mkdir(process.env.WORKSPACE_ARTIFACTS,{recursive:true});await page.screenshot({path:path.join(process.env.WORKSPACE_ARTIFACTS,'workspace-'+width+'.png'),fullPage:true});await page.locator('#theme').click();await page.screenshot({path:path.join(process.env.WORKSPACE_ARTIFACTS,'workspace-light-'+width+'.png'),fullPage:true})}
  await pop('#format-panel','#format-toggle');await bounds('#format-panel');await page.locator('[name=fmt][value=jpg]').check();await convert()
  assert.match(await downloadButton.getAttribute('download'),/\.jpg$/)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No body overflow')
  await settings();await page.locator('#range').fill('4');await close();await run.click();await page.waitForFunction(()=>!document.querySelector('#run').disabled);assert.equal(await downloadButton.isVisible(),false);assert.match(await page.locator('#status').textContent(),/Page range/)
  // Three-file strict range test, shared source-page navigation and explicit View result.
  const makeFile=async(name,n)=>{const d=await PDFDocument.create(),f=await d.embedFont(StandardFonts.Helvetica);for(let i=1;i<=n;i++)d.addPage([612,792]).drawText(name+' page '+i,{font:f,size:24,x:50,y:690});return {name,mimeType:'application/pdf',buffer:Buffer.from(await d.save())}}
  await pop('#queue-panel','#files-toggle');await page.getByRole('button',{name:'Remove mixed-synthetic.pdf'}).click();await close()
  assert.equal(await page.locator('#workspace').isVisible(),false)
  assert.equal(await page.locator('#drop-zone').isVisible(),true)
  if(process.env.WORKSPACE_ARTIFACTS)await page.screenshot({path:path.join(process.env.WORKSPACE_ARTIFACTS,'empty-'+width+'.png'),fullPage:true})
  const fixtures=await Promise.all([makeFile('Six-A.pdf',6),makeFile('Six-B.pdf',6),makeFile('Three.pdf',3)])
  await page.locator('#file').setInputFiles(fixtures)
  await page.locator('#original-paper canvas').waitFor()
  await pop('#format-panel','#format-toggle');await page.locator('[name=fmt][value=txt]').check();await close()
  await settings();await page.locator('#range').fill('3-5');await close()
  assert.equal(await page.locator('.converted-side').isVisible(),false)
  assert.equal(await page.locator('#preview-tabs').isVisible(),false)
  if(process.env.WORKSPACE_ARTIFACTS)await page.screenshot({path:path.join(process.env.WORKSPACE_ARTIFACTS,'loaded-'+width+'.png'),fullPage:true})
  await page.locator('#next-page').click();await convert();assert.equal(await page.locator('.original-side').isVisible(),true);assert.match(await page.locator('#source-page').textContent(),/2 \/ 6/);if(width>=820){await page.locator('[data-preview=compare]').click();await page.waitForFunction(()=>document.querySelector('#source-page').textContent.includes('3 / 6'));assert.ok(await page.locator('.original-side').isVisible())};await page.locator('[data-preview=converted]').click();await page.waitForFunction(()=>document.querySelector('#source-page').textContent.includes('3 / 6'))
  assert.match(await page.locator('#converted-paper').textContent(),/Six-A.pdf page 3/)
  await pop('#queue-panel','#files-toggle');await bounds('#queue-panel')
  assert.equal(await page.locator('#files li').count(),3)
  assert.equal(await page.locator('#files .download-link').count(),2)
  assert.match(await page.locator('#files li').nth(2).textContent(),/Page range/i)
  assert.equal(await page.locator('#all').isVisible(),true)
  if(process.env.WORKSPACE_ARTIFACTS)await page.screenshot({path:path.join(process.env.WORKSPACE_ARTIFACTS,'files-'+width+'.png'),fullPage:true})
  await page.locator('#files li').nth(1).locator('.file-select').click();await close()
  await page.waitForFunction(()=>document.querySelector('#source-page').textContent.includes('1 / 6'))
  await pop('#queue-panel','#files-toggle');await page.locator('#files li').nth(1).locator('.result-view').click();await close()
  await page.waitForFunction(()=>document.querySelector('#source-page').textContent.includes('3 / 6'))
  assert.match(await page.locator('#converted-paper').textContent(),/Six-B.pdf page 3/)
  await page.locator('[data-preview=original]').click();await page.locator('#original-paper canvas').waitFor();await page.waitForFunction(()=>document.querySelector('#source-page').textContent.includes('3 / 6'))
  await page.locator('[data-preview=converted]').click();await page.locator('#converted-paper').getByText('Six-B.pdf page 3').waitFor()
  assert.match(strFromU8(await download()),/Six-B.pdf page 3/)
  await pop('#queue-panel','#files-toggle');const ev=page.waitForEvent('download');await page.locator('#all').click();const zip=unzipSync(new Uint8Array(await readFile(await (await ev).path())));assert.deepEqual(Object.keys(zip),['Six-A.txt','Six-B.txt']);assert.match(strFromU8(zip['Six-A.txt']),/Six-A.pdf page 5/);assert.ok(!strFromU8(zip['Six-A.txt']).includes('page 6'));await close()
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No body overflow')
  await pop('#help-panel','#help-toggle');await bounds('#help-panel');for(const link of await page.locator('#help-panel a').all()){const href=await link.getAttribute('href');const response=await page.request.get(new URL(href,page.url()).href);assert.ok(response.ok());assert.ok((await response.text()).length>100)}await close()
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await page.close()
  console.log(width+'px: mixed PDF grid + image fallback, page range, synchronized preview, actual OCR, theme, manual download, invalid range, local processing passed')
 }
}finally{await browser.close()}
