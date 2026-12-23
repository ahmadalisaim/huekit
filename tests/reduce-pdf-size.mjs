import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {PDFDocument,PDFName,PDFRawStream,PDFString} from 'pdf-lib'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
const home=new URL(process.argv[2]||'http://127.0.0.1:5186/')
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
const nm=PDFName.of
async function fixture(photo){
 const d=await PDFDocument.create();d.setTitle('Privacy test');const page=d.addPage([612,792]);const img=await d.embedJpg(photo)
 page.drawImage(img,{x:20,y:60,width:280,height:370});page.drawText('Selectable source text',{x:25,y:740,size:18})
 const url='https://example.org/huekit-test',ann=d.context.obj({Type:'Annot',Subtype:'Link',Rect:[20,710,240,730],A:{S:'URI',URI:PDFString.of(url)}});page.node.addAnnot(d.context.register(ann))
 const t=d.getForm().createTextField('Reference');t.setText('Keep form value');t.addToPage(page,{x:40,y:650,width:190,height:28})
 const p2=d.addPage([420,510]);p2.drawText('Page two remains searchable',{x:22,y:430,size:14})
 return Buffer.from(await d.save({useObjectStreams:false}))
}
async function inspect(data){
 const d=await PDFDocument.load(data);assert.equal(d.getPageCount(),2);assert.equal(d.getTitle(),'Privacy test');assert.equal(d.getForm().getTextField('Reference').getText(),'Keep form value')
 const task=getDocument({data:Uint8Array.from(data),isEvalSupported:false,useSystemFonts:true});const g=await task.promise
 try{const p=await g.getPage(1),p2=await g.getPage(2);assert.equal(p.view[2],612);assert.equal(p2.view[2],420)
 assert.ok((await p.getTextContent()).items.some(i=>i.str==='Selectable source text'))
 assert.ok((await p2.getTextContent()).items.some(i=>i.str==='Page two remains searchable'))
 assert.ok((await p.getAnnotations()).some(a=>a.url==='https://example.org/huekit-test'))}finally{await task.destroy()}
 return d.context.enumerateIndirectObjects().map(i=>i[1]).find(o=>o instanceof PDFRawStream&&o.dict.get(nm('Subtype'))===nm('Image'))
}
try{
 const b=await browser.newPage();const jpeg=await b.evaluate(()=>{const c=document.createElement('canvas');c.width=1800;c.height=2400;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);let seed=1;for(let i=0;i<130000;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;g.fillStyle='rgb('+[seed&255,(seed>>8)&255,(seed>>16)&255].join(',')+')';g.fillRect(seed%1800,(seed>>>9)%2400,4,4)}g.fillStyle='black';g.font='34px sans-serif';g.fillText('Synthetic scanned invoice',50,80);return c.toDataURL('image/jpeg',.98).split(',')[1]});await b.close()
 const original=await fixture(Buffer.from(jpeg,'base64')),inputImg=await inspect(original)
 const signed=await PDFDocument.create();signed.addPage();signed.catalog.set(nm('Perms'),signed.context.obj({}));const signedData=Buffer.from(await signed.save())
 const little=await PDFDocument.create();little.addPage();const optimized=Buffer.from(await little.save())
 for(const width of [1280,390,320]){
  const page=await browser.newPage({viewport:{width,height:800},hasTouch:width<600});page.setDefaultTimeout(25000)
  const foreign=[],errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==home.origin||r.method()!=='GET'))foreign.push(r.url())})
  await page.goto(home.href);await page.getByRole('searchbox',{name:'Search tools'}).fill('compress PDF')
  const card=page.getByRole('link',{name:/Reduce PDF Size/});await card.click();await page.getByRole('heading',{name:'Reduce PDF Size',exact:true}).waitFor();await page.locator('#file:enabled').waitFor({state:'attached'})
  async function load(data,n='proof.pdf'){await page.locator('#file').setInputFiles({name:n,mimeType:'application/pdf',buffer:data})}
  await load(original)
  const tests=width===1280?['gentle','balanced','small']:['balanced'];const sizes={}
  for(const mode of tests){await page.locator('input[value="'+mode+'"]').check();await page.getByRole('button',{name:'Reduce file size'}).click();await page.getByRole('heading',{name:'Your smaller PDF is ready'}).waitFor()
   const exportP=page.waitForEvent('download');await page.getByRole('link',{name:'Download smaller PDF'}).click();const dl=await exportP;assert.equal(dl.suggestedFilename(),'proof-smaller.pdf');const bytes=await readFile(await dl.path());assert.ok(bytes.length<original.length);sizes[mode]=bytes.length
   const image=await inspect(bytes);if(mode==='gentle')assert.deepEqual(Buffer.from(image.getContents()),Buffer.from(inputImg.getContents()));else assert.ok(image.getContentsSize()<inputImg.getContentsSize()*.90,mode+' '+image.getContentsSize()+'/'+inputImg.getContentsSize()+' · '+await page.locator('#detail').textContent())
  }
  if(width===1280){assert.ok(sizes.small<sizes.balanced&&sizes.balanced<sizes.gentle);await load(optimized,'already-small.pdf');await page.getByRole('button',{name:'Reduce file size'}).click();await page.getByRole('heading',{name:'Keep your original PDF'}).waitFor();assert.equal(await page.locator('#download').isVisible(),false)
   await load(signedData,'signed.pdf');await page.getByRole('button',{name:'Reduce file size'}).click();await page.getByRole('status').filter({hasText:'left untouched'}).waitFor();assert.equal(await page.locator('#download').isVisible(),false)
   await load(Buffer.from('not pdf'),'bad.pdf');await page.getByRole('button',{name:'Reduce file size'}).click();await page.getByRole('status').filter({hasText:'does not look'}).waitFor()
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);assert.deepEqual(foreign,[]);console.log('Reduce PDF Size, '+width+'px original '+original.length+' B →',sizes,'; searchable text, links, forms, and both page sizes verified');await page.close()
 }
}finally{await browser.close()}