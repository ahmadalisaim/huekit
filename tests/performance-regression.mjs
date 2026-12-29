import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium,webkit} from 'playwright'
import {PDFDocument,PDFName,PDFRawStream,pushGraphicsState,concatTransformationMatrix,drawObject,popGraphicsState} from 'pdf-lib'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
const home=new URL(process.argv[2]||'http://127.0.0.1:5329/')
const browser=process.env.HUEKIT_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
async function newPage(tool,extras={}){
 const p=await browser.newPage({viewport:{width:1280,height:1000},acceptDownloads:true,...extras})
 p.on('pageerror',err=>console.error('Page error:',err.message))
 await p.goto(new URL('tools/'+tool+'/',home).href)
 return p
}
async function image(p){
 return Buffer.from(await p.evaluate(()=>{
  const c=document.createElement('canvas');c.width=430;c.height=340
  const g=c.getContext('2d');const b=g.createLinearGradient(0,0,410,300)
  b.addColorStop(0,'#e1ddc2');b.addColorStop(1,'#93b7c5');g.fillStyle=b;g.fillRect(0,0,430,340)
  g.fillStyle='#d74836';g.beginPath();g.ellipse(215,164,92,107,.1,0,2*Math.PI);g.fill()
  g.fillStyle='#ffa42b';g.beginPath();g.ellipse(213,152,34,41,0,0,2*Math.PI);g.fill()
  return c.toDataURL('image/png').split(',')[1]
 }), 'base64')
}
const nm=PDFName.of
try{
 // A worker startup failure must not hang the batch. Other tools use the
 // fallback canvas path; verify that path produces real downloadable bytes.
 {
  const p=await browser.newPage({viewport:{width:390,height:820}})
  const errors=[];p.on('pageerror',e=>errors.push(e.message))
  await p.addInitScript(()=>{window.Worker=class{postMessage(){queueMicrotask(()=>this.onerror?.(new Event('error')))}terminate(){}}})
  await p.goto(new URL('tools/image-toolkit/',home).href)
  const b=await image(p)
  await p.locator('#files').setInputFiles(['one.png','two.png','three.png'].map(name=>({name,mimeType:'image/png',buffer:b})))
  await p.waitForFunction(()=>document.querySelectorAll('#items li').length===3)
  await p.locator('#run').click()
  await p.waitForFunction(()=>document.querySelectorAll('a.download').length===3)
  for(const a of await p.locator('a.download').all()){
   assert.deepEqual(await a.evaluate(async el=>{const im=await createImageBitmap(await(await fetch(el.href)).blob());return[im.width,im.height]}),[430,340])
  }
  assert.deepEqual(errors,[]);await p.close()
  console.log('Image batch recovers from async worker startup failure, three real outputs')
 }
 {
  const p=await newPage('background-remover')
  const b=await image(p),file={name:'fixture.png',mimeType:'image/png',buffer:b}
  const engineRequests=[];p.on('request',r=>{if(r.url().includes('u2netp.onnx'))engineRequests.push(r.url())})
  await p.locator('#file').setInputFiles(file)
  await p.locator('#run').click()
  await p.locator('#save:enabled').waitFor({timeout:120000})
  await p.locator('#trim').check()
  await p.locator('#brush-erase').click()
  const canvas=p.locator('#preview')
  await canvas.scrollIntoViewIfNeeded()
  const state=()=>canvas.evaluate(c=>({w:c.width,h:c.height,alpha:c.getContext('2d').getImageData(Math.round(c.width*.5),Math.round(c.height*.5),1,1).data[3]}))
  const before=await state();assert.equal(before.w,430);assert.equal(before.h,340);assert.ok(before.alpha>220)
  const box=await canvas.boundingBox()
  await p.mouse.move(box.x+box.width*.3,box.y+box.height*.5);await p.mouse.down();assert.equal(await p.locator('#save').isDisabled(),true)
  await p.mouse.move(box.x+box.width*.7,box.y+box.height*.5);await p.mouse.up()
  assert.equal((await state()).alpha,0);await p.locator('#save:enabled').waitFor()
  await p.locator('#brush-reset').click();assert.ok((await state()).alpha>220)
  await p.locator('#brush-off').click()
  await p.locator('#file').setInputFiles(file);await p.locator('#run').click()
  await p.locator('#save:enabled').waitFor({timeout:120000})
  assert.equal(engineRequests.length,1)
  await p.close();console.log('Background trim + continuous brush + reset + warm model second run passed')
 }
 {
  const p=await newPage('reduce-pdf-size')
  const doc=await PDFDocument.create()
  const page=doc.addPage([600,800]);page.drawText('Text remains selectable',{x:40,y:760,size:16})
  const w=1024,h=768,rgb=new Uint8Array(w*h*3)
  let seed=1;for(let i=0;i<rgb.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;rgb[i]=seed>>>24}
  const stream=doc.context.flateStream(rgb,{Type:'XObject',Subtype:'Image',Width:w,Height:h,ColorSpace:'DeviceRGB',BitsPerComponent:8})
  const ref=doc.context.register(stream),name=page.node.newXObject('Photo',ref)
  page.pushOperators(pushGraphicsState(),concatTransformationMatrix(540,0,0,405,30,120),drawObject(name),popGraphicsState())
  const original=Buffer.from(await doc.save())
  await p.locator('#file').setInputFiles({name:'flate.pdf',mimeType:'application/pdf',buffer:original})
  await p.locator('input[value="balanced"]').check();await p.locator('#run').click()
  await p.locator('#download:visible').waitFor({timeout:60000})
  const dl=p.waitForEvent('download');await p.locator('#download').click();const output=await readFile(await(await dl).path())
  assert.ok(output.length<original.length*.8)
  const result=await PDFDocument.load(output)
  const streams=result.context.enumerateIndirectObjects().map(x=>x[1]).filter(x=>x instanceof PDFRawStream&&x.dict.get(nm('Subtype'))===nm('Image'))
  assert.ok(streams.some(x=>x.dict.get(nm('Filter'))===nm('DCTDecode')))
  const task=getDocument({data:Uint8Array.from(output),useSystemFonts:true});const independent=await task.promise
  try{const pg=await independent.getPage(1);assert.ok((await pg.getTextContent()).items.some(x=>x.str==='Text remains selectable'))}finally{await task.destroy()}
  await p.close();console.log('Opaque Flate image optimized; independent PDF reader preserved native text',original.length,output.length)
 }
}finally{await browser.close()}
