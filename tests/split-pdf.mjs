import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PDFDocument,PDFName,PDFString,degrees,decodePDFRawStream} from 'pdf-lib'
import {chromium,webkit} from 'playwright'
import {unzipSync} from 'fflate'
import {build,preview} from 'vite';import {mkdtemp} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path'
import {plan,inspect,split} from '../tools/split-pdf/core.js'
const pdf=await PDFDocument.create()
for(const [i,t] of ['Alpha','Bravo','Charlie'].entries()){const p=pdf.addPage([230+i,340+i]);p.drawText(t,{x:20,y:30});if(i===1){p.setRotation(degrees(90));p.setCropBox(2,4,190,300)}}
const bytes=await pdf.save(),doc=await inspect(bytes)
assert.deepEqual(plan('extract','3,1-2',3),[[0,1,2]]);assert.deepEqual(plan('ranges','3,1-2',3),[[2],[0,1]])
for(const input of ['','0','4','1,1','2-1','1,','1.2'])assert.throws(()=>plan('extract',input,3))
await assert.rejects(inspect(new TextEncoder().encode('not a PDF')),/not a PDF/)
const sig=await PDFDocument.load(bytes);sig.catalog.set(PDFName.of('Fixture'),sig.context.register(sig.context.obj({Type:'Sig',Reason:PDFString.of('synthetic')})));await assert.rejects(inspect(await sig.save()),/unsigned/)
const [extracted]=await split(doc,[[1]]);const check=await PDFDocument.load(extracted);const p=check.getPage(0)
assert.deepEqual(p.getSize(),{width:231,height:341});assert.equal(p.getRotation().angle,90);assert.equal(p.getCropBox().x,2)
assert.match(Buffer.from(decodePDFRawStream(p.doc.context.lookup(p.node.Contents().get(0))).decode()).toString(),/427261766F/i)
const url=process.argv[2];let server=null;if(!url){const outDir=await mkdtemp(path.join(tmpdir(),'huekit-split-test-'));await build({configFile:false,base:'./',publicDir:false,build:{outDir,emptyOutDir:false,rolldownOptions:{input:path.resolve('tools/split-pdf/index.html')}},logLevel:'warn'});server=await preview({configFile:false,build:{outDir},preview:{port:0,host:'127.0.0.1'}})};const target=url||'http://127.0.0.1:'+server.httpServer.address().port+'/tools/split-pdf/'
console.log('Core checks passed. Starting browser:',target);const browser=process.env.HUEKIT_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{for(const width of [320,390,1280]){
 const page=await browser.newPage({viewport:{width,height:800}}), downloaded=[],offsite=[];page.on('download',d=>downloaded.push(d));page.on('request',req=>{if(/^https?:/.test(req.url())&&new URL(req.url()).origin!==new URL(target).origin)offsite.push(req.url())})
 page.setDefaultTimeout(18000);page.on('pageerror',console.error);await page.goto(target,{waitUntil:'domcontentloaded'});assert.ok(await page.locator('#work').isHidden())
 if(width===390)await page.locator('#theme').click()
 const file=async(name,buffer)=>page.locator('#file').setInputFiles({name,buffer:Buffer.from(buffer),mimeType:'application/pdf'})
 await file('bad.pdf',[1,2,3]);await page.waitForFunction(()=>document.querySelector('#error').textContent.includes('not a PDF'))
 await file('sample.pdf',bytes);await page.locator('#gallery img[src]').first().waitFor();await page.locator('#range').fill('2,9');await page.locator('#generate').click();await page.waitForFunction(()=>document.querySelector('#error').textContent.includes('between'))
 await page.locator('#range').fill('1-3');await page.locator('#gallery button').nth(1).click();assert.equal(await page.locator('#range').inputValue(),'1, 3')
 await page.locator('#generate').click();await page.locator('#downloads a').waitFor();assert.equal(downloaded.length,0)
 const grab=async(sel)=>{const [dl]=await Promise.all([page.waitForEvent('download'),page.locator(sel).click()]);return readFile(await dl.path())}
 const a=await PDFDocument.load(await grab('#downloads a'));assert.deepEqual(a.getPages().map(p=>p.getWidth()),[230,232])
 await page.locator('#mode').selectOption('ranges');assert.ok(await page.locator('#results').isHidden());await page.locator('#range').fill('2-3, 1');await page.locator('#generate').click();await page.locator('#zip a').waitFor()
 const z=unzipSync(await grab('#zip a'));assert.deepEqual(Object.keys(z),['sample-pages-2-3.pdf','sample-page-1.pdf'])
 await page.locator('#mode').selectOption('pages');await page.locator('#generate').click();await page.locator('#zip a').waitFor();assert.equal(await page.locator('#downloads a').count(),3)
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(offsite,[]);await page.close();console.log(width+'px passed')
}}finally{await browser.close();await server?.close()}



