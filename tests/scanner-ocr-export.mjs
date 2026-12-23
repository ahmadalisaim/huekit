import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
const home=new URL(process.argv[2]||'http://127.0.0.1:5202/')
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{for(const width of [1280,390]){
 const ctx=await browser.newContext({viewport:{width,height:820},hasTouch:width<600}),req=[],external=[],errors=[]
 try{
 await ctx.route('**/*',r=>{const url=r.request().url();if(/^https?:/.test(url)){req.push(url);if(new URL(url).origin!==home.origin||r.request().method()!=='GET'){external.push(url);return r.abort()}}return r.continue()})
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(home.href);await p.locator('#tool-search').fill('scanner');await p.getByRole('link',{name:/Document Scanner/}).click();await p.waitForFunction(()=>typeof document.querySelector('#files').onchange==='function')
 const lines=['Invoice number 4827','Service order 9216']
 const fixtures=await p.evaluate(lines=>lines.map((txt,i)=>{const c=document.createElement('canvas');c.width=1400;c.height=380;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.fillStyle='black';g.font='58px Arial';g.fillText('Document scanner reference',60,130);g.fillText(txt,60,240);return c.toDataURL('image/png').split(',')[1]}),lines)
 await p.locator('#files').setInputFiles(fixtures.map((v,i)=>({name:'sample'+i+'.png',mimeType:'image/png',buffer:Buffer.from(v,'base64')})))
 await p.waitForFunction(()=>document.querySelector('#count').textContent==='2 pages'&&!document.querySelector('#save').disabled)
 const check=p.getByRole('checkbox',{name:'Searchable PDF (English OCR)'}),model=/ocr-model|tesseract|traineddata|worker\.min-[^/]+\.js/i
 assert.equal(await check.isChecked(),false);assert.equal(req.filter(x=>model.test(x)).length,0)
 let latestBytes;const exportText=async()=>{const waiting=p.waitForEvent('download',{timeout:150000});const failure=p.waitForFunction(()=>document.querySelector('#export-state').textContent.includes('export failed'),null,{timeout:150000}).then(()=>{throw Error('Export failed; recent asset paths: '+req.slice(-9).map(x=>new URL(x).pathname).join(', '))});await p.locator('#save').click();const dl=await Promise.race([waiting,failure]);const bytes=await readFile(await dl.path());latestBytes=bytes;const doc=await getDocument({data:new Uint8Array(bytes),useSystemFonts:true}).promise;try{const out=[];for(let i=1;i<=doc.numPages;i++){const pg=await doc.getPage(i);out.push((await pg.getTextContent()).items.map(x=>x.str).join(' ').replace(/\s+/g,' '))}return out}finally{await doc.cleanup()}}
 const noText=await exportText();assert.deepEqual(noText,['','']);assert.equal(req.filter(x=>model.test(x)).length,0)
 await check.check();await p.waitForFunction(()=>document.querySelector('#size-estimate').textContent.includes('before the OCR text layer'));assert.equal(req.filter(x=>model.test(x)).length,0)
 const text=await exportText();assert.ok(text[0].includes(lines[0]),JSON.stringify(text));assert.ok(text[1].includes(lines[1]),JSON.stringify(text));assert.ok(req.some(x=>x.includes('eng.traineddata.gz')));assert.ok((await p.locator('#export-state').textContent()).includes('searchable words'))
 const editor=await ctx.newPage();await editor.goto(new URL('tools/pdf-editor/',home).href);await editor.waitForFunction(()=>document.querySelector('#file')?.disabled===false);await editor.locator('#file').setInputFiles({name:'scanned.pdf',mimeType:'application/pdf',buffer:latestBytes});await editor.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Ready.'));for(const [i,needle] of ['4827','9216'].entries()){await editor.locator('#find-query').fill(needle);await editor.waitForFunction(([needle,i])=>[...document.querySelectorAll('#find-results button')].some(b=>b.textContent.includes(needle)&&b.querySelector('small')?.textContent==='Page '+(i+1)),[needle,i],{timeout:60000}).catch(async e=>{throw Error('Find '+width+' '+needle+': '+await editor.locator('#find-results').innerText()+' / '+await editor.locator('#find-count').innerText()+' / '+e.message)});}await editor.close();console.log(width+'px: Search in PDF Editor found each exported label on the correct page.');
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);console.log(width+'px scanner UI: OFF gives image-only PDF, ON adds selectable English on both pages, no model until export, same-origin only.')
 }finally{await ctx.close()}
}}finally{await browser.close()}
