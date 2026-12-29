// QR → PDF: printable sheets, stamping onto an existing PDF (incl. rotated and
// cropped pages), and the in-memory PDF handoff. Every produced PDF is rendered
// with pdf.js and its QR codes are decoded with jsQR, so placement is verified
// exactly as a reader would see it.
// Usage: BROWSER_CHANNEL=chrome node tests/qr-pdf.mjs [http://127.0.0.1:5173/]
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {chromium} from 'playwright'
import {PDFDocument,PDFName,degrees,rgb} from 'pdf-lib'
import {matrix,render,inks} from '../tools/qr-code-generator/engine.js'
import {placeOnPage,stampPdf,STAMP_SIZES} from '../tools/qr-code-generator/pdf.js'
const require=createRequire(import.meta.url)
const home=new URL(process.argv[2]||process.env.HUEKIT_TEST_URL||'http://127.0.0.1:5173/')
const target=new URL('tools/qr-code-generator/',home)
const URL_TEXT='https://example.com/qr-pdf?x=1'

// Placement math: the code lands in the requested *visual* corner for every page rotation.
{
  const box={x:0,y:0,width:600,height:800},s=86,m=24
  assert.deepEqual(placeOnPage({box,rotation:0},'bottom-right',s),{x:600-m-s,y:m,size:s})
  assert.deepEqual(placeOnPage({box,rotation:0},'top-left',s),{x:m,y:800-m-s,size:s})
  assert.deepEqual(placeOnPage({box,rotation:90},'bottom-right',s),{x:600-m-s,y:800-m-s,size:s})
  assert.deepEqual(placeOnPage({box,rotation:180},'bottom-right',s),{x:m,y:800-m-s,size:s})
  assert.deepEqual(placeOnPage({box,rotation:270},'bottom-right',s),{x:m,y:m,size:s})
  assert.deepEqual(placeOnPage({box:{x:50,y:70,width:600,height:800},rotation:0},'bottom-left',s),{x:50+m,y:70+m,size:s})
  const c=placeOnPage({box,rotation:0},'center',s);assert.equal(c.x,(600-s)/2);assert.equal(c.y,(800-s)/2)
  assert.equal(placeOnPage({box:{x:0,y:0,width:100,height:100},rotation:0},'center',130).size,52)
}

// Source PDF for stamping: portrait, landscape, a /Rotate 90 page and a cropped page.
async function sourcePdf(){
  const doc=await PDFDocument.create()
  const add=(size,fn)=>{const p=doc.addPage(size);p.drawRectangle({x:0,y:0,width:size[0],height:size[1],color:rgb(.93,.95,1)});fn?.(p);return p}
  add([612,792]);add([842,595]);add([612,792],p=>p.setRotation(degrees(90)));add([612,792],p=>p.setCropBox(40,60,500,640))
  return Buffer.from(await doc.save())
}
const source=await sourcePdf()

// Node-side: stamping preserves pages and refuses encrypted / broken input clearly.
{
  const output=render(matrix(URL_TEXT,'M'),inks.Black)
  const r=await stampPdf(new File([source],'brief.pdf',{type:'application/pdf'}),{output,ink:inks.Black,pages:'all'})
  assert.equal(r.pages,4);assert.equal(r.total,4);assert.equal(r.file.name,'brief-qr.pdf')
  assert.equal((await PDFDocument.load(await r.file.arrayBuffer())).getPageCount(),4)
  await assert.rejects(stampPdf(new File([Buffer.from('%PDF-1.7 broken')],'x.pdf',{type:'application/pdf'}),{output,ink:inks.Black}),/Could not read this PDF/)
  const signed=await PDFDocument.load(source);signed.catalog.set(PDFName.of('Fixture'),signed.context.register(signed.context.obj({Type:'Sig'})))
  await assert.rejects(stampPdf(new File([await signed.save()],'signed.pdf'),{output,ink:inks.Black}),/unsigned PDF/)
  const tiny=placeOnPage({box:{x:5,y:10,width:20,height:30}},'bottom-right',86);assert.ok(tiny.x>=5&&tiny.y>=10&&tiny.x+tiny.size<=25&&tiny.y+tiny.size<=40)
  assert.throws(()=>placeOnPage({box:{x:0,y:0,width:16,height:40}},'center',86),/too small/)
  assert.equal(STAMP_SIZES.medium,86)
}

const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{
  const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true});const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(target.href,{waitUntil:'networkidle'})
  await page.addScriptTag({path:require.resolve('jsqr')})
  // Render a PDF with pdf.js (served by the dev server) and decode codes in given visual regions (fractions of the page).
  await page.evaluate(async base=>{
    const lib=await import(base+'node_modules/pdfjs-dist/build/pdf.min.mjs')
    lib.GlobalWorkerOptions.workerSrc=base+'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'
    window.decodePdf=async(b64,regions)=>{
      const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0)),doc=await lib.getDocument({data:bytes}).promise,out=[]
      for(let i=1;i<=doc.numPages;i++){
        const pg=await doc.getPage(i),vp=pg.getViewport({scale:2}),c=document.createElement('canvas');c.width=vp.width;c.height=vp.height
        await pg.render({canvas:c,canvasContext:c.getContext('2d'),viewport:vp}).promise
        const g=c.getContext('2d'),found=[]
        for(const [x,y,w,h] of regions(i)){const d=g.getImageData(Math.round(x*c.width),Math.round(y*c.height),Math.round(w*c.width),Math.round(h*c.height));found.push(window.jsQR(d.data,d.width,d.height)?.data??null)}
        out.push({w:vp.width,h:vp.height,found})
      }
      return out
    }
  },home.href)
  const decode=(buf,regions)=>page.evaluate(({b64,regions})=>window.decodePdf(b64,new Function('i','return '+regions)),{b64:buf.toString('base64'),regions})
  const download=async()=>{const dl=page.waitForEvent('download');await page.locator('#pdf-download').click();const f=await dl;return {name:f.suggestedFilename(),buf:await readFile(await f.path())}}

  // Gated until a code exists.
  assert.equal(await page.locator('#pdf-download').isDisabled(),true)
  await page.locator('#pdf-status').filter({hasText:'Create a code above'}).waitFor()
  await page.locator('[name="url"]').fill(URL_TEXT)
  await page.waitForFunction(()=>!document.querySelector('#pdf-download').disabled)

  // One large code (Unicode caption), then a 4 × 5 sticker sheet on US Letter.
  await page.locator('[name="caption"]').fill('Scan me · Café 日本語')
  let r=await download();assert.equal(r.name,'huekit-qr-sheet.pdf');assert.match(r.buf.subarray(0,5).toString(),/%PDF-/)
  let res=await decode(r.buf,'[[0,0,1,1]]');assert.equal(res.length,1);assert.equal(res[0].found[0],URL_TEXT)
  await page.locator('#pdf-status').filter({hasText:'One large code on A4. Downloaded.'}).waitFor()
  await page.locator('[name="layout"]').selectOption('4x5');await page.locator('[name="paper"]').selectOption('letter')
  r=await download();res=await decode(r.buf,'[[0,0,.27,.22],[.73,.78,.27,.22],[.28,.41,.215,.18]]')
  assert.deepEqual(res[0].found,[URL_TEXT,URL_TEXT,URL_TEXT]);assert.equal(Math.round(res[0].w/res[0].h*100),Math.round(612/792*100))
  await page.locator('#pdf-status').filter({hasText:'20 codes on US Letter'}).waitFor()

  // Stamp mode: needs a PDF; drop zone highlights for files; stamped corner decodes on every page incl. rotated/cropped ones.
  await page.locator('.seg label',{hasText:'Add to my PDF'}).click()
  assert.equal(await page.locator('#pdf-download').isDisabled(),true)
  await page.locator('#pdf-status').filter({hasText:'Choose the PDF'}).waitFor()
  await page.evaluate(()=>{const z=document.querySelector('#stamp-drop'),dt=new DataTransfer();dt.items.add(new File(['x'],'a.pdf',{type:'application/pdf'}));z.dispatchEvent(new DragEvent('dragenter',{dataTransfer:dt,bubbles:true,cancelable:true}))})
  assert.equal(await page.locator('#stamp-drop').evaluate(z=>z.classList.contains('over')),true)
  await page.evaluate(()=>document.querySelector('#stamp-drop').dispatchEvent(new DragEvent('dragleave',{bubbles:true})))
  await page.locator('#stamp-file').setInputFiles({name:'previous.pdf',mimeType:'application/pdf',buffer:source})
  await page.locator('#stamp-info').filter({hasText:'previous.pdf'}).waitFor()
  await page.locator('#stamp-file').setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('hi')})
  await page.locator('#pdf-status.warn').filter({hasText:'Choose a PDF file.'}).waitFor()
  assert.equal(await page.locator('#pdf-download').isDisabled(),true, 'Invalid replacement must not leave the previous private document selected')
  await page.locator('#stamp-file').setInputFiles({name:'brief.pdf',mimeType:'application/pdf',buffer:source})
  await page.locator('#stamp-info').filter({hasText:'brief.pdf'}).waitFor()
  await page.locator('[name="position"]').selectOption('top-left');await page.locator('[name="size"]').selectOption('large');await page.locator('[name="pages"]').selectOption('all')
  r=await download();assert.equal(r.name,'brief-qr.pdf')
  res=await decode(r.buf,'[[0,0,.45,.45],[.55,.55,.45,.45]]')
  assert.equal(res.length,4)
  for(const [i,p] of res.entries()){assert.equal(p.found[0],URL_TEXT,'top-left code on page '+(i+1));assert.equal(p.found[1],null,'no code bottom-right on page '+(i+1))}
  assert.ok(res[2].w>res[2].h,'rotated page renders landscape')
  await page.locator('#pdf-status').filter({hasText:'Code added to 4 pages of 4.'}).waitFor()
  await page.locator('[name="pages"]').selectOption('last');await page.locator('[name="position"]').selectOption('bottom-right')
  r=await download();res=await decode(r.buf,'[[.55,.55,.45,.45]]')
  assert.deepEqual(res.map(p=>p.found[0]),[null,null,null,URL_TEXT])

  // Handoff: the stamped PDF opens in PDF Editor from memory.
  const shelf=page.locator('#pdf-handoff .hk-result-shelf')
  await shelf.locator('.hk-shelf-title',{hasText:'Open PDF in another tool'}).waitFor()
  const pills=await shelf.locator('.hk-result-pill').allTextContents();assert.deepEqual(pills,['PDF Editor','Merge PDF & Images','Reduce PDF Size'])
  await shelf.locator('.hk-result-pill',{hasText:'PDF Editor'}).click()
  await page.locator('dialog.wf-stage .wf-bar [role=status]',{hasText:'Opened from QR Code Generator'}).waitFor({timeout:60000})
  const editor=page.frameLocator('dialog.wf-stage iframe')
  await editor.locator('canvas').first().waitFor({timeout:60000})
  await page.locator('dialog.wf-stage .wf-bar button').click()
  const leave=page.locator('dialog.wf-leave');if(await leave.isVisible().catch(()=>false))await leave.getByRole('button',{name:'Continue anyway'}).click()
  await page.locator('dialog.wf-stage').waitFor({state:'detached'})
  await page.locator('#pdf-status').filter({hasText:'Opened in PDF Editor.'}).waitFor()

  // The PNG shelf still targets image tools only.
  const pngPills=await page.locator('.preview .hk-result-pill').allTextContents();assert.ok(pngPills.length>0&&pngPills.every(t=>!/PDF Editor|Reduce|Protect|Split/.test(t)),pngPills.join())

  // Changing the code invalidates PDF actions until the new code renders.
  await page.locator('[name="url"]').fill('');await page.locator('#pdf-status').filter({hasText:'Create a code above'}).waitFor();assert.equal(await page.locator('#pdf-download').isDisabled(),true)
  assert.deepEqual(errors,[])
  await page.close()

  // Responsive light/dark: no horizontal overflow and the panel stays reachable.
  for(const [width,dark] of [[320,false],[390,true],[1280,true]]){
    const p=await browser.newPage({viewport:{width,height:800}});const errs=[];p.on('pageerror',e=>errs.push(e.message))
    await p.addInitScript(d=>{try{localStorage.setItem('theme',d?'dark':'')}catch{}},dark)
    await p.goto(target.href,{waitUntil:'networkidle'});await p.locator('[name="url"]').fill(URL_TEXT)
    await p.locator('.seg label',{hasText:'Add to my PDF'}).click()
    await p.waitForFunction(()=>document.querySelector('#pdf-status').textContent.includes('Choose the PDF'))
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow at '+width)
    assert.equal(await p.evaluate(()=>document.documentElement.classList.contains('dark')),dark)
    assert.deepEqual(errs,[]);await p.close()
  }
  console.log('QR → PDF: placement math, sheets (single + 4×5, Unicode caption), stamping on rotated/cropped pages, file validation, dropzone, PDF Editor handoff and responsive light/dark checks passed')
}finally{await browser.close()}
