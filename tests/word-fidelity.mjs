import assert from 'node:assert/strict'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {chromium,webkit} from 'playwright'
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib'
import {unzipSync,strFromU8} from 'fflate'

const home=new URL(process.argv[2]||'http://127.0.0.1:5175/')
const browser=process.env.CONVERTER_ENGINE==='webkit'?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{
 const draw=await browser.newPage()
 const pic=await draw.evaluate(()=>{const c=document.createElement('canvas');c.width=480;c.height=340;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.fillStyle='#175b8b';g.fillRect(20,20,110,130);g.fillStyle='#eee';g.fillRect(140,32,280,100);g.fillStyle='#111';g.font='28px Arial';g.fillText('SYNTHETIC SCAN 123',18,210);g.fillText('Example photograph',18,260);return c.toDataURL('image/png').split(',')[1]});await draw.close()
 const doc=await PDFDocument.create(),regular=await doc.embedFont(StandardFonts.Helvetica),heavy=await doc.embedFont(StandardFonts.HelveticaBold)
 const image=await doc.embedPng(Buffer.from(pic,'base64'))
 const black=rgb(.08,.08,.08),blue=rgb(.15,.43,.72),green=rgb(.22,.62,.34),light=rgb(.94,.96,.98)
 const p=()=>doc.addPage([612,792])
 const t=(page,s,x,y,size=12,font=regular)=>page.drawText(s,{font,size,x,y,color:black})
 const h=(page,text)=>t(page,text,42,736,24,heavy)
 const box=(page,x,y,w,height,color=black)=>page.drawRectangle({x,y,width:w,height,color})
 const rule=(page,x,y,w,height)=>box(page,x,y,w,height)
 const stroke=(page,x,y,w,height)=>page.drawRectangle({x,y,width:w,height,borderWidth:.6,borderColor:black})
 // 1. Conventional text and headings stay native, with no picture fallback.
 const ordinary=p();h(ordinary,'Ordinary editable report')
 t(ordinary,'First paragraph uses genuine text.',42,690)
 t(ordinary,'Second paragraph remains selectable.',42,642)
 // 2. PDF producers paint borders as narrow filled rectangles, not stroke ops.
 // One full-span merged heading and three ordinary columns.
 const thin=p();h(thin,'Thin rules report')
 const edges=[56,180,335,526],top=676,ys=[676,648,620,592,564]
 for(const y of ys)rule(thin,edges[0],y,edges.at(-1)-edges[0],.72)
 for(const x of [edges[0],edges.at(-1)])rule(thin,x,ys.at(-1),.72,top-ys.at(-1))
 for(const x of edges.slice(1,-1))rule(thin,x,ys.at(-1),.72,ys[1]-ys.at(-1))
 const heading='Merged heading for all three columns'
 t(thin,heading,(edges[0]+edges.at(-1)-heavy.widthOfTextAtSize(heading,12))/2,top-18,12,heavy)
 const tableRows=[['Code','Category','Total'],['A001','Green paper','24'],['A002','Blue folder','17']]
 tableRows.forEach((row,i)=>row.forEach((v,j)=>t(thin,v,edges[j]+7,ys[i+1]-18,11,i?regular:heavy)))
 t(thin,'Native table caption below',56,526)
 // 3. Painted individual cells with two repeated values supplied as one run.
 const painted=p();h(painted,'Painted cells report')
 const cols=[60,180,211,280,450],rows=[['Ref','Test','State','Note'],['001','WXYZ','WXYZ','Ready'],['002','AB','CD','Done']]
 for(let r=0;r<3;r++)for(let c=0;c<4;c++){
   const y=658-r*26;box(painted,cols[c],y,cols[c+1]-cols[c],26,light);stroke(painted,cols[c]+.3,y+.3,cols[c+1]-cols[c]-.6,25.4)
   if(r===1&&c===1)t(painted,'WXYZ WXYZ',181.9,y+10,9.27)
   else if(!(r===1&&c===2))t(painted,rows[r][c],cols[c]+5,y+10,8)
 }
 t(painted,'A native table and this caption.',60,566)
 // 4. Localized vector chart, with its label text inside the chart boundary.
 const chart=p();h(chart,'Chart summary remains editable')
 t(chart,'Introductory paragraph outside chart.',42,690)
 stroke(chart,92,390,428,230)
 chart.drawLine({start:{x:123,y:425},end:{x:490,y:425},thickness:1,color:black})
 chart.drawLine({start:{x:123,y:425},end:{x:123,y:585},thickness:1,color:black})
 ;[[155,86,blue],[245,130,green],[335,100,blue]].forEach(([x,high,color],i)=>{box(chart,x,425,57,high,color);t(chart,['GRAPH-A','GRAPH-B','GRAPH-C'][i],x,408,9);t(chart,String(high),x+18,431+high,10)})
 t(chart,'Bar chart',252,597,13,heavy)
 t(chart,'Final native paragraph after the graphic.',42,340)
 // 5. Complex vectors span and overlap native paragraphs: preserve as page art.
 const complex=p();h(complex,'COMPLEX VECTOR SENTINEL')
 for(let i=0;i<32;i++){
   let x=34+(i*53)%500,y=88+(i*67)%578
   complex.drawEllipse({x,y,xScale:30+i%14,yScale:22+i%10,borderWidth:1.4,borderColor:i%2?blue:green,opacity:.65})
   complex.drawLine({start:{x:42,y:95+i*19},end:{x:565,y:740-i*19},thickness:.8,color:blue,opacity:.45})
 }
 t(complex,'Overlapping vector diagram with native notes.',42,510,13,heavy)
 t(complex,'Illustration crosses the central paragraph.',180,350)
 t(complex,'Another free-positioned annotation.',270,240)
 // 6. Irregular staggered two-column prose (not a table).
 const two=p();h(two,'MULTI COLUMN SENTINEL')
 for(let i=0;i<8;i++){
   t(two,['Left column with flowing discussion','The next line continues its thought','Another distinct sentence continues','Variable baselines identify prose'][i%4],44,678-i*17.5,10)
   t(two,['Right hand column independent prose','Separate article with its own rhythm','Independent flowing paragraph','No relation to adjacent left text'][i%4],346,670-i*19.6,10)
 }
 // 7. Isolated embedded raster and native text should remain separate.
 const raster=p();h(raster,'Embedded photograph caption')
 t(raster,'Native text before picture.',42,690)
 raster.drawImage(image,{x:160,y:410,width:264,height:187})
 t(raster,'Native caption after photograph.',42,370)
 // 8. Mixed batch containing image-only scan uses full-page picture fallback.
 const scan=p();scan.drawImage(image,{x:36,y:170,width:540,height:382.5})
 // 9. Normal page after all fallback cases must not be dropped.
 const last=p();h(last,'Last page remains editable')
 t(last,'END OF FIDELITY REGRESSION',42,690)
 const fixture={name:'synthetic-fidelity.pdf',mimeType:'application/pdf',buffer:Buffer.from(await doc.save())}
 if(process.env.WORD_ARTIFACTS){await mkdir(process.env.WORD_ARTIFACTS,{recursive:true});await writeFile(path.join(process.env.WORD_ARTIFACTS,'fidelity-source.pdf'),fixture.buffer)}
 for(const width of (process.env.WORD_WIDTHS||'1280,390,320').split(',').map(Number)){
   const page=await browser.newPage({viewport:{width,height:820}}),errors=[],external=[]
   page.setDefaultTimeout(90000);page.on('pageerror',e=>errors.push(e.stack||e.message))
   page.on('request',req=>{if(/^https?:/.test(req.url())&&(new URL(req.url()).origin!==home.origin||req.method()!=='GET'))external.push([req.method(),req.url()])})
   let downloads=0;page.on('download',()=>downloads++)
   await page.goto(new URL('tools/pdf-converter/',home).href)
   await page.waitForFunction(()=>!document.querySelector('#file').disabled)
   await page.locator('#file').setInputFiles(fixture);await page.locator('#original-paper canvas').waitFor()
   assert.ok(await page.locator('#word-editable').isChecked());await page.locator('#run').click()
   await page.waitForFunction(()=>!document.querySelector('#run').disabled);assert.equal(downloads,0)
   await page.locator('#preview-download').waitFor()
   const event=page.waitForEvent('download');await page.locator('#preview-download').click();const dl=await event
   assert.equal(dl.suggestedFilename(),'synthetic-fidelity.docx')
   const bytes=await readFile(await dl.path())
   if(process.env.WORD_ARTIFACTS&&width===1280)await writeFile(path.join(process.env.WORD_ARTIFACTS,'fidelity-export.docx'),bytes)
   const files=unzipSync(bytes),xml=strFromU8(files['word/document.xml'])
   // Independently parse the actual delivered OOXML instead of relying on the layout model.
   const results=await page.evaluate(xml=>{
      const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
      const d=new DOMParser().parseFromString(xml,'application/xml')
      if(d.querySelector('parsererror'))throw Error(d.querySelector('parsererror').textContent)
      const by=(e,n)=>Array.from(e.getElementsByTagNameNS('*',n))
      const value=(e,k)=>e.getAttributeNS(W,k)
      const text=e=>by(e,'t').map(n=>n.textContent).join(' ')
      const sections=[];let s={text:[],tables:[],pictures:[],size:[]}
      function finish(section){const size=by(section,'pgSz')[0];s.size=[Number(value(size,'w')),Number(value(size,'h'))];sections.push(s);s={text:[],tables:[],pictures:[],size:[]}}
      for(const e of d.getElementsByTagNameNS(W,'body')[0].children){
         if(e.localName==='sectPr'){finish(e);continue}
         s.text.push(text(e))
         for(const table of e.localName==='tbl'?[e]:by(e,'tbl')){
           s.tables.push({rows:by(table,'tr').map(row=>by(row,'tc').map(c=>({text:text(c),span:Number(value(by(c,'gridSpan')[0]||c,'val'))||1}))),
             borders:by(table,'tblBorders').flatMap(b=>Array.from(b.children).map(x=>[x.localName,value(x,'val')]))})
         }
         s.pictures.push(...by(e,'docPr').map(x=>x.getAttribute('name')))
         const section=by(e,'sectPr')[0];if(section)finish(section)
      }
      return sections.map(s=>({...s,text:s.text.join(' ')}))
   },xml)
   // Print exact counts before assertions for diagnosis without exposing any real data.
   console.log(width+'px sections: '+JSON.stringify(results.map(s=>({text:s.text.slice(0,70),tables:s.tables.length,pictures:s.pictures}))))
   assert.equal(results.length,9);assert.ok(results.every(s=>JSON.stringify(s.size)==='[12240,15840]'))
   const native=(index,label,pictures=0,tables=0)=>{const s=results[index-1];assert.ok(s.text.includes(label),'page '+index+' native text');assert.equal(s.tables.length,tables,'page '+index+' tables');assert.equal(s.pictures.length,pictures,'page '+index+' pictures');assert.ok(s.pictures.every(x=>x.startsWith('PDF picture ')),'page '+index+' must contain no full-page fallback');return s}
   const fallback=(index)=>{const s=results[index-1];assert.equal(s.text.trim(),'','fallback page '+index+' must not duplicate native text');assert.equal(s.tables.length,0);assert.equal(s.pictures.length,1);assert.match(s.pictures[0],/^Rendered PDF page /)}
   native(1,'Ordinary editable report')
   const a=native(2,'Thin rules report',0,1);assert.match(a.text,/Native table caption below/)
   assert.deepEqual(a.tables[0].rows.map(r=>r.map(c=>c.text)),[[heading],...tableRows]);assert.equal(a.tables[0].rows[0][0].span,3,'true merged heading spans three columns')
   assert.equal(a.tables[0].borders.filter(x=>x[1]==='single').length,6)
   const b=native(3,'Painted cells report',0,1);assert.deepEqual(b.tables[0].rows.map(r=>r.map(c=>c.text.trim())),rows)
   const c=native(4,'Chart summary remains editable',1);assert.match(c.text,/Final native paragraph/);assert.doesNotMatch(c.text,/GRAPH-A|GRAPH-B|GRAPH-C|Bar chart/)
   fallback(5);fallback(6)
   const d=native(7,'Embedded photograph caption',1);assert.match(d.text,/Native caption after photograph/)
   fallback(8);native(9,'END OF FIDELITY REGRESSION')
   assert.equal(Object.keys(files).filter(k=>k.startsWith('word/media/')).length,5)
   await page.locator('#files-toggle').click()
   const warning=await page.locator('#files .file-note').textContent();console.log(width+'px warning: '+warning)
   assert.match(warning,/Complex layout: source page\(s\) 5, 6 preserved as full-page pictures \(not editable\)/i)
   assert.match(warning,/1 scan page\(s\) kept as pictures \(not editable\)/i)
   await page.keyboard.press('Escape')
   await page.locator('[data-preview=converted]').click()
   const pageNo=page.locator('#source-page')
   for(let i=2;i<=9;i++){
     await page.locator('#next-page').click();await page.waitForFunction(i=>document.querySelector('#source-page').textContent.includes(i+' / 9'),i)
     if([5,6,8].includes(i))await page.locator('#converted-paper img').waitFor({state:'visible',timeout:12000})
     else await page.locator('#converted-paper .word-paper').waitFor({state:'visible',timeout:12000})
   }
   assert.match(await pageNo.textContent(),/9 \/ 9/)
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   assert.deepEqual(errors,[]);assert.deepEqual(external,[])
   if(process.env.WORD_ARTIFACTS&&width===1280)await writeFile(path.join(process.env.WORD_ARTIFACTS,'fidelity-export.docx'),bytes)
   await page.close()
   console.log(width+'px: native paragraphs, thin-filled merged grid, repeated cells, isolated chart, complex layout and multi-column fallback, raster and mixed scan, sections, previews, local-only passed')
 }
}finally{await browser.close()}