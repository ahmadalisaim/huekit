import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {chromium,webkit} from 'playwright'
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib'
import {unzipSync,strFromU8} from 'fflate'
const home=new URL(process.argv[2]||'http://127.0.0.1:5173/')
const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica)
for(let i=0;i<2;i++){const p=doc.addPage(i===0?[320,440]:[440,320]);let y=260
  for(const [a,b] of i===0?[['Item ID','Qty'],['0007','21'],['=1+2','5'],['0009','277']]:[['Final page','Done']]){
    p.drawText(a,{font,size:12,x:24,y});p.drawText(b,{font,size:12,x:172,y});y-=24
  }
}
const fixture={name:'Items.pdf',mimeType:'application/pdf',buffer:Buffer.from(await doc.save())}
const blank=await PDFDocument.create();blank.addPage([180,120]).drawRectangle({x:10,y:15,width:40,height:30,color:rgb(.2,.3,.8)})
const blankFile={name:'Drawing.pdf',mimeType:'application/pdf',buffer:Buffer.from(await blank.save())}
const browser=process.env.CONVERTER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{for(const width of [1280,390,320]){
 const page=await browser.newPage({viewport:{width,height:720}}),errors=[],external=[]
 let downloadCount=0;page.on('download',()=>downloadCount++)
 page.setDefaultTimeout(25000)
 page.on('pageerror',e=>errors.push(e.stack||e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==home.origin||r.method()!=='GET'))external.push([r.method(),r.url()])})
 await page.goto(home.href);await page.locator('#tool-search').fill('xlsx');await page.locator('#tool-grid').getByRole('link',{name:/PDF Converter/}).click()
 assert.equal(await page.title(),'PDF Converter | HueKit');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await page.waitForFunction(()=>document.querySelector('#file')&&!document.querySelector('#file').disabled)
 assert.equal(await page.locator('#run').isDisabled(),true)
 await page.locator('#file').setInputFiles(fixture)
 const pop=async(panel,toggle)=>{if(!await page.locator(panel).isVisible())await page.locator(toggle).click()}
 const files=()=>pop('#queue-panel','#files-toggle')
 const close=async()=>{await page.keyboard.press('Escape')}
 const format=async ext=>{await pop('#format-panel','#format-toggle');await page.locator('[name=fmt][value='+ext+']').check();await close()}
 const remove=async filename=>{await files();await page.getByRole('button',{name:'Remove '+filename,exact:true}).click();await close()}
 const ready=()=>page.locator('#preview-download')
 async function result(ext,fileExt){
  await format(ext)
  const run=page.locator('#run');assert.ok(await run.isVisible())
  assert.equal(await ready().isVisible(),false);const prior=downloadCount
  await run.click()
  await page.waitForFunction(()=>!document.querySelector('#run').disabled || document.body.dataset.state==='result')
  await ready().waitFor({state:'visible'})
  assert.equal(downloadCount,prior)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  async function download(){const event=page.waitForEvent('download');await ready().click();const d=await event;assert.equal(d.suggestedFilename().split('.').at(-1),fileExt);assert.equal(d.suggestedFilename(),await ready().getAttribute('download'));return new Uint8Array(await readFile(await d.path()))}
  const out=await download();if(ext==='txt')assert.deepEqual(await download(),out);return out
 }
 for(const ext of ['txt','xlsx','docx','pptx','jpg','png']){
  const bytes=await result(ext,['jpg','png'].includes(ext)?'zip':ext)
  if(ext==='txt'){const txt=strFromU8(bytes);assert.deepEqual(txt.split('\n\f\n'),['Item ID\tQty\n0007\t21\n=1+2\t5\n0009\t277','Final page\tDone']);continue}
  const files=unzipSync(bytes)
  if(['jpg','png'].includes(ext)){
    assert.deepEqual(Object.keys(files),['page-001.'+ext,'page-002.'+ext])
    for(const [i,raw] of Object.values(files).entries()){
     const dims=await page.evaluate(async data=>{const b=await createImageBitmap(new Blob([Uint8Array.from(data)]));return [b.width,b.height]},Array.from(raw))
     assert.deepEqual(dims,i===0?[640,880]:[880,640])
    }continue
  }
  assert.ok(files['[Content_Types].xml']);assert.ok(files['_rels/.rels'])
  for(const [k,v] of Object.entries(files)){if(!/\.(xml|rels)$/.test(k))continue
   const info=await page.evaluate(xml=>{const d=new DOMParser().parseFromString(xml,'application/xml');return {error:d.querySelector('parsererror')?.textContent,links:Array.from(d.getElementsByTagNameNS('*','Relationship')).filter(e=>e.getAttribute('TargetMode')!=='External').map(e=>e.getAttribute('Target'))}},strFromU8(v))
   assert.ok(!info.error,k+': '+info.error)
   for(const target of info.links){const prefix=path.posix.dirname(k).replace(/_rels$/,'');assert.ok(files[path.posix.normalize(path.posix.join(prefix,target)).replace(/^\//,'')],k+': '+target)}
  }
  if(ext==='docx'){const xml=strFromU8(files['word/document.xml']);for(const fragment of ["0007","21","Final page","Done","<w:tbl>"])assert.ok(xml.includes(fragment),fragment);assert.equal((xml.match(/<w:sectPr>/g)||[]).length,2)}
  if(ext==='xlsx'){const cells=strFromU8(files['xl/worksheets/sheet1.xml']);assert.match(cells,/<c r="A2" t="inlineStr"><is><t xml:space="preserve">0007/);assert.match(cells,/<c r="B2" t="inlineStr"><is><t xml:space="preserve">21/);assert.match(cells,/B4[^<]*><is><t[^>]*>277/);assert.match(cells,/A3[^<]*><is><t[^>]*>=1\+2/);assert.ok(!cells.includes('<f>'));assert.match(strFromU8(files['xl/worksheets/sheet2.xml']),/Final page/)}
  if(ext==='pptx'){const slides=Object.keys(files).filter(k=>/^ppt\/slides\/slide\d+\.xml$/.test(k));assert.equal(slides.length,2);for(const k of slides)assert.match(strFromU8(files[k]),/<p:pic>/);assert.equal(Object.keys(files).filter(k=>/^ppt\/media\/.*\.(jpe?g)$/i.test(k)).length,2)}
 }
 await remove('Items.pdf');await page.locator('#file').setInputFiles(blankFile);assert.equal(await ready().isVisible(),false)
 for(const ext of ['txt','docx','xlsx']){await format(ext);await page.locator('#run').click();await page.locator('#status').filter({hasText:/No selectable text found/}).waitFor();await page.waitForFunction(()=>!document.querySelector('#run').disabled);assert.ok(await page.locator('#run').isVisible())}
 const jpg=await result('jpg','jpg');assert.deepEqual(Array.from(jpg.slice(0,3)),[255,216,255])
 await remove('Drawing.pdf');await page.locator('#file').setInputFiles({name:'invalid.pdf',mimeType:'application/pdf',buffer:Buffer.from('not a PDF')});await page.locator('#run').click();await page.locator('#status').filter({hasText:/Could not convert/}).waitFor();assert.equal(await ready().isVisible(),false)
 // Multi-file path: append and remove, duplicate names, healthy files survive failures.
 await remove('invalid.pdf')
 await page.locator('#file').setInputFiles([fixture,blankFile]);await page.locator('#file').setInputFiles([fixture,{name:'invalid.pdf',mimeType:'application/pdf',buffer:Buffer.from('bad')}])
 assert.equal(await page.locator('#files li').count(),4)
 for(const ext of ['txt','xlsx','docx','pptx','jpg','png']){
  await format(ext)
  assert.equal(await ready().isVisible(),false);const prior=downloadCount
  await page.locator('#run').click();await page.waitForFunction(()=>!document.querySelector('#run').disabled)
  await files();const n=['txt','xlsx','docx'].includes(ext)?2:3
  assert.equal(await page.locator('#files .download-link').count(),n)
  assert.equal(await page.locator('#all').isVisible(),true);assert.equal(downloadCount,prior)
  const names=await page.locator('#files .download-link').evaluateAll(links=>links.map(a=>a.download));assert.equal(new Set(names).size,n);assert.ok(names.some(x=>x.startsWith('Items (2)')))
  assert.match(await page.locator('#files li').last().textContent(),/Could not convert/);if(n===2)assert.match(await page.locator('#files li').nth(1).textContent(),/No selectable text/)
  const save=async link=>{const wait=page.waitForEvent('download');await link.click();const d=await wait;return new Uint8Array(await readFile(await d.path()))}
  const packed=await save(page.locator('#all')),all=unzipSync(packed)
  if(ext==='jpg'||ext==='png'){
    assert.equal(Object.keys(all).length,5);assert.ok(Object.keys(all).every(k=>!k.endsWith('.zip')));assert.ok(all['Drawing.'+ext]);assert.ok(all['pages/01-Items/page-002.'+ext]);assert.ok(all['pages/03-Items (2)/page-001.'+ext])
  }else{
    assert.deepEqual(Object.keys(all),names);assert.deepEqual(all[names[0]],await save(page.locator('.download-link').first()))
    if(ext==='txt'){assert.deepEqual(await save(page.locator('#all')),packed);assert.match(strFromU8(all[names[0]]),/0007/)}
    else assert.ok(unzipSync(all[names[0]])['[Content_Types].xml'])
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 }
 await remove('invalid.pdf');assert.equal(await ready().isVisible(),false);assert.equal(await page.locator('#all').getAttribute('href'),null)
 if(width===1280){
  await page.locator('#file').setInputFiles(Array.from({length:18},(_,i)=>({...fixture,name:'sample-'+i+'.pdf'})))
  assert.equal(await page.locator('#files li').count(),20);assert.match(await page.locator('#status').textContent(),/20-file limit/)
  await page.evaluate(()=>{document.querySelector('#run').click();document.querySelector('#cancel').click()})
  await page.waitForFunction(()=>!document.querySelector('#run').disabled);assert.match(await page.locator('#status').textContent(),/Stopped/);assert.equal(await ready().isVisible(),false)
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await page.close();console.log(width+'px: all six downloads, OOXML relationships, text cells, page dimensions, image-only and invalid PDF handling passed.')
}}finally{await browser.close()}