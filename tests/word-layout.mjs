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
 // Generated form: short eight-column ruled grid, unequal widths, individually
 // painted cells, multiple baselines, enclosing decorative box and two pictures.
 const formDoc=await PDFDocument.create(),form=formDoc.addPage([612,792])
 const sans=await formDoc.embedFont(StandardFonts.Helvetica),heavy=await formDoc.embedFont(StandardFonts.HelveticaBold)
 const emblem=await formDoc.embedPng(Buffer.from(pic,'base64'))
 form.drawImage(emblem,{x:55,y:702,width:502,height:64})
 form.drawImage(emblem,{x:277,y:486,width:58,height:58})
 function centered(value,x,baseline,size,font=sans){form.drawText(value,{x:x-font.widthOfTextAtSize(value,size)/2,y:792-baseline,size,font})}
 const frame=(x,t,w,h,fill=false)=>form.drawRectangle({x,y:792-t-h,width:w,height:h,...(fill?{color:rgb(.98,.98,.98)}:{borderWidth:.6,borderColor:rgb(.2,.2,.2)})})
 frame(30,94,552,119);centered('Engineering report',306,107,13,heavy);centered('Inspection notes',306,121,13,heavy)
 centered('One compact table with centered values.',306,134,10);centered('Results',306,157,12,heavy)
 const bx=[31,76,121,192,268,426,457,513,582]
 const values=[[['Ref'],['Lot'],['Part'],['Type'],['Description'],['Qty'],['Test','state'],['Sign','off']],[['003'],['Blue','panel'],['Left','housing'],['Thin'],['Brushed','aluminum'],['WXYZ'],['WXYZ'],['Yes']]]
 for(let r=0;r<2;r++)for(let c=0;c<8;c++){const t=162+r*25.5,w=bx[c+1]-bx[c],lines=values[r][c]
   frame(bx[c],t,w,25.5,true);frame(bx[c]+.3,t+.3,w-.6,24.9)
   // A PDF producer can emit neighboring repeated cell values in one text
   // operation. A single merged item spans columns 6 and 7 here.
   if(r===1&&c===5)form.drawText('WXYZ WXYZ',{x:427.9,y:792-(t+16),size:9.27,font:sans})
   else if(!(r===1&&c===6))lines.forEach((v,n)=>centered(v,bx[c]+w/2,t+(lines.length===1?16:10)+n*10,8,r?sans:heavy))
 }
 centered('Review completed',306,224,9);centered('Example data only',306,235,9)
 const illustrated=await wrap(formDoc,'synthetic-form.pdf')
 if(process.env.WORD_ARTIFACTS){await mkdir(process.env.WORD_ARTIFACTS,{recursive:true});await writeFile(path.join(process.env.WORD_ARTIFACTS,'illustrated-source.pdf'),illustrated.buffer)}
 for(const width of (process.env.WORD_WIDTHS||'1280,390,320').split(',').map(Number)){
  const page=await browser.newPage({viewport:{width,height:800}}),errors=[],external=[]
  page.setDefaultTimeout(45000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==home.origin||r.method()!=='GET'))external.push([r.method(),r.url()])})
  let downloads=0;page.on('download',()=>downloads++)
  await page.goto(new URL('tools/pdf-converter/',home).href)
  await page.waitForFunction(()=>document.querySelector('#file')&&!document.querySelector('#file').disabled)
  await page.locator('#file').setInputFiles(invoice)
  assert.ok(await page.locator('[name=fmt][value=docx]').isChecked())
  const options=async()=>{if(!await page.locator('#settings-panel').isVisible())await page.locator('#settings-toggle').click()};const close=async()=>page.keyboard.press('Escape');const remove=async name=>{await page.locator('#files-toggle').click();await page.getByRole('button',{name:'Remove '+name,exact:true}).click();await close()}
  const mode=page.locator('#word-appearance')
  assert.ok(await page.locator('#word-editable').isChecked())
  async function convert(expected,asset){
   const prior=downloads
   await page.locator('#run').click()
   await page.waitForFunction(()=>!document.querySelector('#run').disabled)
   assert.equal(await page.locator('#preview-download').isVisible(),true,await page.locator('#status').textContent())
   assert.equal(downloads,prior)
   const ready=page.waitForEvent('download');await page.locator('#preview-download').click();const dl=await ready;assert.equal(dl.suggestedFilename(),expected)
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
   assert.ok(!info.error);await options();return {files,info}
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
  await mode.focus();await mode.press('Space');assert.ok(await mode.isChecked());await close();assert.equal(await page.locator('#preview-download').isVisible(),false)
  const visual=await convert('synthetic-invoice.docx','appearance')
  assert.deepEqual(visual.info.sizes,info.sizes);assert.equal(visual.info.pictures,2);assert.equal(visual.info.text.trim(),'')
  const media=Object.entries(visual.files).filter(([k])=>k.startsWith('word/media/'));assert.equal(media.length,2)
  for(const [i,[,v]] of media.entries()){
   const [w,h]=await page.evaluate(async data=>{const img=await createImageBitmap(new Blob([Uint8Array.from(data)]));const s=[img.width,img.height];img.close();return s},Array.from(v));assert.equal(w>h,i===1)
  }
  await close();await remove('synthetic-invoice.pdf')
  await page.locator('#file').setInputFiles(illustrated);await options();await page.locator('#word-editable').check();await close()
  const formOut=await convert('synthetic-form.docx','illustrated')
  assert.deepEqual(formOut.info.tables.map(t=>t.map(r=>r.map(c=>c.trim()))),[values.map(r=>r.map(c=>c.join('')))], 'two actual rows, all eight native cells, no wrapped text lost')
  assert.equal(formOut.info.pictures,2)
  assert.equal(formOut.info.grids[0].filter(b=>b[1]==='single').length,6)
  assert.ok(formOut.info.widths[0].every((v,i)=>Math.abs(v/20-(bx[i+1]-bx[i]))<2),'source column widths')
  await close();await remove('synthetic-form.pdf')
  await page.locator('#file').setInputFiles(scan);await options();await mode.check();await close()
  const scanOut=await convert('synthetic-scan.docx','scan');assert.equal(scanOut.info.pictures,1);assert.equal(scanOut.info.text.trim(),'')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow')
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await page.close()
  console.log(width+'px: editable Word styles, table, rotated sections; appearance photos, image-only scan, manual downloads and local privacy passed')
 }
}finally{await browser.close()}

