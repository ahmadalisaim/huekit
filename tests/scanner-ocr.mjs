import {build,preview} from 'vite'
import {chromium} from 'playwright'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const dir=await mkdtemp(path.resolve('.ocr-test-'))
let browser,server
try{
await writeFile(path.join(dir,'index.html'),'<script type="module" src="./fixture.js"></script>')
await writeFile(path.join(dir,'fixture.js'),`import {createOcrSession} from '../tools/document-scanner/ocr.js';import {PDFDocument} from 'pdf-lib';
window.run=async()=>{const c=document.createElement('canvas');c.width=1400;c.height=380;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.fillStyle='black';g.font='58px Arial';g.fillText('Document scanner reference',60,130);g.fillText('Invoice number 4827',60,240);
const doc=await PDFDocument.create(),page=doc.addPage([700,190]),p={x:0,y:0,width:700,height:190};page.drawImage(await doc.embedPng(c.toDataURL()),p);const before=await doc.save(); const next=await PDFDocument.load(before);const s=await createOcrSession({onProgress:console.log});try{const stats=await s.addOcrLayer({doc:next,page:next.getPages()[0],canvas:c,placement:p});return {before:Array.from(before),after:Array.from(await next.save()),stats}}finally{await s.close()}}`)
await build({configFile:false,root:dir,publicDir:path.resolve('public'),base:'./',build:{outDir:path.join(dir,'dist')}})
server=await preview({configFile:false,root:dir,preview:{port:0,host:'127.0.0.1'}})
const origin='http://127.0.0.1:'+server.httpServer.address().port
browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
const tab=await browser.newPage();const outbound=[];await tab.context().route('**/*',r=>{if(new URL(r.request().url()).origin!==origin){outbound.push(r.request().url());return r.abort()}return r.continue()})
tab.on('pageerror',e=>console.error(e));tab.on('console',m=>console.log(m.text().slice(0,120)));tab.on('requestfailed',r=>console.error(r.url(),r.failure()));console.log(origin);await tab.goto(origin);await tab.waitForFunction(()=>typeof window.run === "function");const data=await tab.evaluate(()=>window.run())
for(const [field,expected] of [['before',false],['after',true]]){const pdf=await getDocument({data:Uint8Array.from(data[field]),useSystemFonts:true}).promise;const pg=await pdf.getPage(1);const text=(await pg.getTextContent()).items.map(x=>x.str).join(' ').replace(/\s+/g,' ');console.log(field,text);assert.equal(text.includes('Invoice number 4827'),expected);await pdf.cleanup()}
assert.ok(data.stats.words>=6);assert.deepEqual(outbound,[])
}finally{await browser?.close();await server?.close();await rm(dir,{recursive:true,force:true})}




