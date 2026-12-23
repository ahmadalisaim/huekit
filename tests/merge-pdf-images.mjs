import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {PDFDocument,degrees,PDFName,decodePDFRawStream} from 'pdf-lib'
import {preview} from 'vite'
const server=process.argv[2]?null:await preview({preview:{port:0,host:'127.0.0.1'}})
const home=process.argv[2]||'http://127.0.0.1:'+server.httpServer.address().port+'/'
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
async function sample(sizes,signed=false){
 const pdf=await PDFDocument.create()
 for(const [w,h,label] of sizes){const p=pdf.addPage([w,h]);p.drawText(label,{x:10,y:15});if(label==='Alpha'){p.setRotation(degrees(90));p.setCropBox(2,3,w-7,h-8)}}
 if(signed)pdf.context.register(pdf.context.obj({Type:'Sig',ByteRange:[0,1,2,3]}))
 return Buffer.from(await pdf.save())
}
try{
 const one=await sample([[210,313,'Alpha'],[330,221,'Beta']]),two=await sample([[400,501,'Gamma']]),signed=await sample([[210,313,'Alpha']],true)
 for(const width of [320,390,1280]){
  const p=await browser.newPage({viewport:{width,height:800}}), errors=[],net=[]
  p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==new URL(home).origin||r.method()!=='GET'))net.push(r.url())})
  await p.goto(home);await p.getByRole('searchbox').fill('combine photos');await p.getByRole('link',{name:/Merge PDF & Images/}).click()
  const f=p.locator('#files'), run=p.locator('#merge'), rows=p.locator('#list li')
  await p.waitForFunction(()=>!document.querySelector('#files').disabled);assert.ok(await run.isDisabled())
  const image=async(type,w,h)=>Buffer.from(await p.evaluate(([type,w,h])=>{const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');ctx.fillStyle='tomato';ctx.fillRect(0,0,w,h);return c.toDataURL(type).split(',')[1]},[type,w,h]),'base64')
  const jpeg=await image('image/jpeg',30,50),png=await image('image/png',80,40),webp=await image('image/webp',40,70)
  // EXIF orientation 6: 30×50 stored JPEG displays as a 50×30 landscape image.
  const exif=Buffer.from('ffe100224578696600004d4d002a00000008000101120003000000010006000000000000','hex');const rotatedJpeg=Buffer.concat([jpeg.subarray(0,2),exif,jpeg.subarray(2)]);
  const file=(name,mimeType,buffer)=>({name,mimeType,buffer})
  await f.setInputFiles([file('bad.txt','text/plain',Buffer.from('x')),file('signed.pdf','application/pdf',signed)])
  await p.waitForFunction(()=>document.querySelector('#error').textContent.includes('unsigned'));assert.ok(await run.isDisabled())
  await f.setInputFiles([file('one.pdf','application/pdf',one),file('two.pdf','application/pdf',two),file('land.png','image/png',png),file('portrait.webp','image/webp',webp),file('rotated.jpg','image/jpeg',rotatedJpeg),file('photo.jpg','image/jpeg',jpeg)])
  await p.waitForFunction(()=>document.querySelector('#count').textContent.includes('7 pages')&&!document.querySelector('#merge').disabled)
  await p.getByRole('button',{name:'Remove photo.jpg'}).click();await p.getByRole('button',{name:'Move up land.png'}).click()
  if(width===1280){await rows.nth(3).dragTo(rows.first());assert.match(await rows.first().innerText(),/portrait.webp/);await p.getByRole('button',{name:'Move down portrait.webp'}).click();await p.getByRole('button',{name:'Move down portrait.webp'}).click();await p.getByRole('button',{name:'Move down portrait.webp'}).click()}
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await p.locator('#filename').fill('my packet')
  const [download]=await Promise.all([p.waitForEvent('download'),run.click()]);assert.equal(download.suggestedFilename(),'my packet.pdf')
  const out=await PDFDocument.load(await readFile(await download.path()));assert.equal(out.getPageCount(),6)
  const [a,b,img,c,portrait,exifImage]=out.getPages()
  assert.equal(a.getRotation().angle,90);assert.deepEqual(a.getCropBox(),{x:2,y:3,width:203,height:305})
  assert.deepEqual(out.getPages().map(pg=>Object.values(pg.getSize())),[[210,313],[330,221],[841.89,595.28],[400,501],[595.28,841.89],[841.89,595.28]])
  for(const [pg,txt] of [[a,'Alpha'],[b,'Beta'],[c,'Gamma']]){
    const streams=pg.node.Contents().asArray().map(ref=>Buffer.from(decodePDFRawStream(out.context.lookup(ref)).decode()).toString()).join('')
    assert.ok(streams.toLowerCase().includes(Buffer.from(txt).toString('hex')),'Native text: '+txt)
  }
  for(const pg of [img,portrait,exifImage])assert.equal(pg.node.Resources().lookup(PDFName.of('XObject')).keys().length,1)
  assert.deepEqual(errors,[]);assert.deepEqual(net,[]);await p.close()
 }
 console.log('Mixed PDF/JPG/PNG/WebP input, signed and unsupported rejection, ordering, download, original text/boxes/rotation, image orientation, and 320/390/1280 layouts passed.')
}finally{await browser.close();if(server)await new Promise(r=>server.httpServer.close(r))}
