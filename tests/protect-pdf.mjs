import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {build,preview} from 'vite'
import {mkdtemp,cp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {PDFDocument,PDFName} from 'pdf-lib'
import {getDocument,OPS} from 'pdfjs-dist/legacy/build/pdf.mjs'
let server,browser
try{
 let home=process.argv[2];if(!home){const outDir=await mkdtemp(join(tmpdir(),'huekit-protect-build-'));const config={configFile:false,base:'./',build:{outDir,copyPublicDir:false,emptyOutDir:false,rolldownOptions:{input:resolve('tools/protect-pdf/index.html')}},preview:{host:'127.0.0.1',port:0}};await build(config);await cp('public/protect-pdf',join(outDir,'protect-pdf'),{recursive:true});await cp('public/hub-mark.svg',join(outDir,'hub-mark.svg'));server=await preview(config);home=server.resolvedUrls.local[0]}
 const route=new URL('tools/protect-pdf/',home).href
 browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
 const ctx=await browser.newContext({viewport:{width:375,height:790},acceptDownloads:true});const page=await ctx.newPage()
 page.setDefaultTimeout(25000);console.log('Browser ready');const offOrigin=[];ctx.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==new URL(home).origin)offOrigin.push(r.url())})
 const doc=await PDFDocument.create();doc.setTitle('Protect test');const pic=await doc.embedPng('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=');let p=doc.addPage([200,230]);p.drawText('Keeps selectable text',{x:10,y:180,size:12});p.drawImage(pic,{x:10,y:40,width:55,height:40});doc.addPage([150,190]);const bytes=Buffer.from(await doc.save())
 const choose=async(name,buffer)=>page.locator('#file').setInputFiles({name,mimeType:'application/pdf',buffer})
 const phrase='Amber field 90-rouge!',wrong='Incorrect phrase'
 const fill=async()=>{await page.locator('#pass').fill(phrase);await page.locator('#confirm').fill(phrase)}
 await page.goto(route);console.log('Page loaded');await choose('test.pdf',bytes);await page.locator('#pass').fill(phrase);await page.locator('#confirm').fill(wrong);assert.equal(await page.locator('#run').isEnabled(),false);await fill();await page.locator('#run').click()
 await page.waitForFunction(()=>document.querySelector('#download').hasAttribute('href')||document.querySelector('#status').textContent.includes('No copy'));assert.ok(await page.locator('#download').isVisible(),await page.locator('#status').innerText());assert.equal(await page.locator('#pass').inputValue(),'')
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#download').click()]);const locked=await readFile(await download.path());assert.equal(download.suggestedFilename(),'test-protected.pdf')
 console.log('Encrypted download captured');const open=(password)=>getDocument({data:Uint8Array.from(locked),password,useSystemFonts:true}).promise
 await assert.rejects(open(),e=>e.name==='PasswordException'&&e.code===1);await assert.rejects(open(wrong),e=>e.name==='PasswordException'&&e.code===2)
 const reader=await open(phrase);assert.equal(reader.numPages,2);const first=await reader.getPage(1);const text=(await first.getTextContent()).items.map(x=>x.str).join('');assert.equal(text,'Keeps selectable text');assert.ok((await first.getOperatorList()).fnArray.some(op=>[OPS.paintImageXObject,OPS.paintInlineImageXObject,OPS.paintImageMaskXObject,OPS.paintSolidColorImageMask].includes(op)));await reader.cleanup()
 await page.locator('#clear').click();await choose('already-protected.pdf',locked);await fill();await page.locator('#run').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Already encrypted'));assert.equal(await page.locator('#download').isVisible(),false)
 doc.catalog.set(PDFName.of('Perms'),doc.context.obj({}));await choose('signed.pdf',Buffer.from(await doc.save()));await fill();await page.locator('#run').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Signed PDFs'))
 await choose('invalid.pdf',Buffer.from('bad input'));await fill();await page.locator('#run').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('No copy'))
 await page.locator('#theme').click();assert.ok(await page.locator('html').evaluate(x=>x.classList.contains('dark')));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(offOrigin,[]);console.log('PASS Protect PDF: independent password rejection/acceptance, 2 pages with selectable text and image, already-encrypted/signed/invalid refusal, local processing, manual download, dark/mobile layout.')
}finally{await browser?.close();await server?.httpServer.close()}

