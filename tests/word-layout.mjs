import assert from 'node:assert/strict'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {chromium,webkit} from 'playwright'
import {PDFDocument,StandardFonts,rgb,degrees} from 'pdf-lib'
import {unzipSync,strFromU8} from 'fflate'

const home=new URL(process.argv[2]||'http://127.0.0.1:5173/')
const doc=await PDFDocument.create()
const bold=await doc.embedFont(StandardFonts.HelveticaBold),regular=await doc.embedFont(StandardFonts.Helvetica),italic=await doc.embedFont(StandardFonts.HelveticaOblique)
const a=doc.addPage([612,792])
a.drawText('Quarterly summary',{x:48,y:722,font:bold,size:26,color:rgb(.1,.2,.6)})
a.drawText('A synthetic invoice, not customer data.',{x:48,y:681,font:italic,size:12})
a.drawText('The product quantities below are editable.',{x:48,y:659,font:regular,size:12})
const cols=[48,225,370]
for(const [i,row] of [['Product ID','Item','Qty'],['0007','Pencil','21'],['0019','Paper','3'],['0021','Folder','13']].entries()){
  row.forEach((v,k)=>a.drawText(v,{x:cols[k],y:615-i*24,font:i?regular:bold,size:11}))
}
for(const x of [44,221,366,455])a.drawLine({start:{x,y:635},end:{x,y:539},thickness:.5})
for(const y of [635,611,587,563,539])a.drawLine({start:{x:44,y},end:{x:455,y},thickness:.5})
// A second borderless table with a sparse heading and long run touching the next column.
const xs=[48,143,285,430]
const rows=[['Group','Overview'],['01','Short','X','A'],['02','Short','Y','B'],['03','W'.repeat(12),'Z','C'],['04','Short','R','D'],['05','Short','S','E'],['','Continuation']]
rows.forEach((r,i)=>r.forEach((v,k)=>a.drawText(v,{x:i===3&&k===2?278:xs[k],y:450-i*16.5+(i===6?5.4:0),font:regular,size:11})))
const b=doc.addPage([420,595]);b.setRotation(degrees(90))
b.drawText('Second page',{x:150,y:50,font:bold,size:18,rotate:degrees(90)})
const rasterDoc=await PDFDocument.create(), art=rasterDoc.addPage([240,320])
const wrap=async(d,n)=>({name:n,mimeType:'application/pdf',buffer:Buffer.from(await d.save())})
const browser=process.env.CONVERTER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{
 const draw=await browser.newPage()
 const pic=await draw.evaluate(()=>{const c=document.createElement('canvas');c.width=240;c.height=320;const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,240,320);ctx.fillStyle='#184D65';ctx.fillRect(10,10,95,120);ctx.fillStyle='#000';ctx.font='20px sans-serif';ctx.fillText('Image-only scan',15,180);return c.toDataURL('image/png').split(',')[1]})
 await draw.close()
 const photo=await doc.embedPng(Buffer.from(pic,'base64'));a.drawImage(photo,{x:355,y:90,width:120,height:160});b.drawImage(photo,{x:100,y:300,width:90,height:120});const invoice=await wrap(doc,'synthetic-invoice.pdf')
 art.drawImage(await rasterDoc.embedPng(Buffer.from(pic,'base64')),{x:0,y:0,width:240,height:320})
 const scan=await wrap(rasterDoc,'synthetic-scan.pdf')
 for(const width of (process.env.WORD_WIDTHS||'1280,390,320').split(',').map(Number)){
  const page=await browser.newPage({viewport:{width,height:800}}),errors=[],external=[]
  page.setDefaultTimeout(45000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==home.origin||r.method()!=='GET'))external.push([r.method(),r.url()])})
  let downloads=0;page.on('download',()=>downloads++)
  await page.goto(new URL('tools/pdf-converter/',home).href)
  await page.waitForFunction(()=>document.querySelector('#file')&&!document.querySelector('#file').disabled)
  await page.locator('#file').setInputFiles(invoice)
  await page.locator('[name=fmt][value=docx]').check()
  const mode=page.locator('#word-appearance')
  assert.ok(await page.locator('#word-editable').isChecked())
  async function convert(expected,asset){
   const prior=downloads
   await page.locator('#run').click()
   await page.waitForFunction(()=>!document.querySelector('#run').disabled)
   assert.equal(await page.locator('#result').isVisible(),true,await page.locator('#status').textContent())
   assert.equal(downloads,prior)
   const ready=page.waitForEvent('download');await page.locator('#download').click();const dl=await ready;assert.equal(dl.suggestedFilename(),expected)
   const bytes=await readFile(await dl.path())
   if(process.env.WORD_ARTIFACTS&&width===1280){await mkdir(process.env.WORD_ARTIFACTS,{recursive:true});await writeFile(path.join(process.env.WORD_ARTIFACTS,asset+'.docx'),bytes)}
   const files=unzipSync(bytes),xml=strFromU8(files['word/document.xml'])
   // Independent, namespace-aware checks of the exported OOXML, not serializer helpers.
   const info=await page.evaluate(x=>{
    const d=new DOMParser().parseFromString(x,'application/xml')
    const all=(n,t)=>Array.from(n.getElementsByTagNameNS('*',t)),w=(e,a)=>e.getAttributeNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main',a)
    return {error:d.querySelector('parsererror')?.textContent,
     text:all(d,'t').map(n=>n.textContent).join(' '),
     sizes:all(d,'pgSz').map(n=>[Number(w(n,'w')),Number(w(n,'h'))]),
     runs:all(d,'r').map(r=>({text:all(r,'t').map(n=>n.textContent).join(''),bold:!!all(r,'b').length,italic:!!all(r,'i').length,sz:Number(all(r,'sz').map(n=>w(n,'val'))[0]||0)})),
     grids:all(d,'tbl').map(t=>all(t,'tblBorders').flatMap(b=>Array.from(b.children).map(e=>[e.localName,w(e,'val'),w(e,'sz'),w(e,'color')]))),
     widths:all(d,'tbl').map(t=>all(t,'gridCol').map(n=>Number(w(n,'w')))),
     tables:all(d,'tbl').map(t=>all(t,'tr').map(r=>all(r,'tc').map(c=>all(c,'t').map(n=>n.textContent).join('')))),
     pictures:all(d,'blip').length}
   },xml)
   assert.ok(!info.error);return {files,info}
  }
  let {info}=await convert('synthetic-invoice.docx','editable')
  assert.deepEqual(info.sizes,[[12240,15840],[11900,8400]])
  assert.match(info.text,/Quarterly summary/);assert.match(info.text,/Second page/)
  assert.ok(info.runs.some(r=>r.bold&&r.sz>=48&&r.text.includes('Quarterly')),'heading must be large and bold')
  assert.ok(info.runs.some(r=>r.italic&&r.text.includes('synthetic')),'italic body style')
  assert.ok(info.tables.some(t=>t.some(row=>row.join('|')==='0007|Pencil|21')&&t.some(row=>row.join('|')==='0021|Folder|13')),'real editable table cells')
  assert.ok(info.tables.some(t=>t.length===6&&t.some(row=>row[0]==='03'&&row[2]==='Z')&&t.some(row=>row[0]==='05'&&row[1].includes('Continuation'))),'long and sparse rows stay in one table');
  assert.equal(info.pictures,2,'isolated native PDF pictures recovered on both page orientations');assert.equal(info.grids.length,2);for(const borders of info.grids){assert.deepEqual(borders.map(b=>b[0]),['top','left','bottom','right','insideH','insideV']);assert.ok(borders.every(b=>b[1]==='single'&&Number(b[2])>=4&&b[3]!=='FFFFFF'))}
  assert.ok(info.widths.every(cols=>cols.length>=3&&cols.every(w=>w>0)),'explicit native grid geometry');
  await mode.focus();await mode.press('Space');assert.ok(await mode.isChecked());assert.equal(await page.locator('#result').isVisible(),false)
  const visual=await convert('synthetic-invoice.docx','appearance')
  assert.deepEqual(visual.info.sizes,info.sizes);assert.equal(visual.info.pictures,2);assert.equal(visual.info.text.trim(),'')
  const media=Object.entries(visual.files).filter(([k])=>k.startsWith('word/media/'));assert.equal(media.length,2)
  for(const [i,[,v]] of media.entries()){
   const [w,h]=await page.evaluate(async data=>{const img=await createImageBitmap(new Blob([Uint8Array.from(data)]));const s=[img.width,img.height];img.close();return s},Array.from(v));assert.equal(w>h,i===1)
  }
  await page.getByRole('button',{name:'Remove synthetic-invoice.pdf',exact:true}).click()
  await page.locator('#file').setInputFiles(scan)
  const scanOut=await convert('synthetic-scan.docx','scan');assert.equal(scanOut.info.pictures,1);assert.equal(scanOut.info.text.trim(),'')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow')
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await page.close()
  console.log(width+'px: editable Word styles, table, rotated sections; appearance photos, image-only scan, manual downloads and local privacy passed')
 }
}finally{await browser.close()}

