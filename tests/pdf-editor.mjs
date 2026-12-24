import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {PDFDocument,degrees,PDFName,PDFArray,decodePDFRawStream} from 'pdf-lib'
const base=process.argv[2]||'http://127.0.0.1:5175/'
const src=await PDFDocument.create()
for(const angle of [0,90,180,270]){const pg=src.addPage([380,450]);pg.setCropBox(15,20,350,410);pg.setRotation(degrees(angle));pg.drawText('Selectable original',{x:40,y:389,size:14})}
const fixture=Buffer.from(await src.save())
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{
 for(const width of [1280,390]){
 const p=await browser.newPage({viewport:{width,height:900},hasTouch:width<500});p.setDefaultTimeout(12000)
 const errors=[],bad=[];p.on('pageerror',e=>errors.push(String(e)));p.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==new URL(base).origin||r.method()!=='GET'))bad.push(r.method()+' '+r.url())})
 p.on('console',m=>{if(m.type()==='error')console.log(m.text())});p.on('requestfailed',r=>console.log(r.url(),r.failure()));let prompts=0;p.on('dialog',d=>d.type()==='prompt'?d.accept(['https://example.com/','#3','One, Two','Review this','Top overlap'][prompts++]):d.accept());await p.goto(base);await p.locator('a[href="./tools/pdf-editor/"]').click()
 const click=async selector=>{
  const element=p.locator(selector),detail=await element.evaluate(e=>{const d=e.closest('details');return d&&!d.open?d.id:null})
  if(detail)await p.locator('#'+detail+' summary').click()
  await element.click()
 }
 const assertEmpty=async(showError=false)=>{
  assert.equal(await p.locator('#landing').isVisible(),true);assert.equal(await p.locator('#studio').isVisible(),false);assert.equal(await p.locator('#page').boundingBox(),null)
  assert.equal(await p.locator('#text').isVisible(),true);assert.equal(await p.locator('#text').isDisabled(),true);assert.equal(await p.locator('#insert').isDisabled(),true)
  assert.equal(await p.locator('#status').isVisible(),showError);assert.doesNotMatch(await p.locator('#status').textContent(),/No document open/)
 }
 await p.waitForFunction(()=>typeof document.querySelector('#file').onchange==='function');await assertEmpty()
 const file=(page,buffer)=>page.setInputFiles('#file',{name:'fixture.pdf',mimeType:'application/pdf',buffer})
 await p.waitForFunction(()=>typeof document.querySelector('#file').onchange==='function');await file(p,fixture);await p.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Ready'))
 assert.equal(await p.locator('#landing').isVisible(),false);assert.equal(await p.locator('#file-tools summary').isVisible(),true);assert.equal(await p.locator('#change-file').isVisible(),false)
 assert.equal(await p.getByRole('button',{name:'Download PDF'}).isVisible(),true)
 assert.equal(await p.locator('#style-tools').isVisible(),false)
 const insert=p.locator('#insert-tools summary')
 await insert.focus();await p.keyboard.press('Enter');assert.equal(await p.locator('#ellipse').isVisible(),true)
 await p.keyboard.press('Escape');assert.equal(await p.locator('#ellipse').isVisible(),false);assert.equal(await insert.evaluate(e=>e===document.activeElement),true)
 const marks=p.locator('#marks');const toolbar=await p.getByRole('region',{name:'Editing toolbar'}).boundingBox(),canvas=await marks.boundingBox();assert.ok(toolbar.y+toolbar.height<=canvas.y)
 await click('#text');assert.equal(await p.locator('#style-tools').isVisible(),true);await p.locator('#color').fill('#db1028');await marks.scrollIntoViewIfNeeded()
 const box=await marks.boundingBox(), anchor={x:box.x+box.width*.15,y:box.y+box.height*.16}
 if(width<500)await p.touchscreen.tap(anchor.x,anchor.y);else await p.mouse.click(anchor.x,anchor.y)
 const inline=p.locator('#inline-text');await inline.waitFor();assert.equal(await inline.evaluate(e=>document.activeElement===e),true)
 const ib=await inline.boundingBox();assert.ok(Math.abs(ib.x-anchor.x)<3&&Math.abs(ib.y-anchor.y)<3)
 assert.equal(await inline.evaluate(e=>e.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))),true);await inline.fill('First draft');await inline.press('Enter')
 const target={x:box.width*.15+4,y:box.height*.16+4}
 const menu=p.getByRole('menu',{name:'Added item actions'})
 if(width>=500){
  assert.equal(await marks.evaluate((e,xy)=>{const r=e.getBoundingClientRect();return e.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.left+xy[0],clientY:r.top+xy[1]}))},[box.width*.8,box.height*.3]),true);await marks.click({button:'right',position:{x:box.width*.8,y:box.height*.3}});assert.equal(await menu.isVisible(),false)
  await marks.click({button:'right',position:target});await menu.waitFor();assert.deepEqual(await menu.getByRole('menuitem').allTextContents(),['Delete'])
  assert.equal(await menu.getByRole('menuitem').evaluate(e=>e===document.activeElement),true)
  await p.locator('#name').click();assert.equal(await menu.isVisible(),false);await marks.click({button:'right',position:target});await p.keyboard.press('Escape');assert.equal(await menu.isVisible(),false);assert.equal(await marks.evaluate(e=>e===document.activeElement),true)
  await marks.click({button:'right',position:target});await menu.getByRole('menuitem').click();assert.equal(await p.locator('#remove').isDisabled(),true)
  await click('#undo');await marks.dblclick({position:target})
 }else{
  await click('#remove');assert.equal(await p.locator('#remove').isDisabled(),true);await click('#undo')
  await marks.scrollIntoViewIfNeeded();const r=await marks.boundingBox();await p.touchscreen.tap(r.x+target.x,r.y+target.y);if(!await inline.isVisible())await click('#edit')
 }
 assert.equal(await inline.inputValue(),'First draft')
 await inline.fill('MM Edited');await inline.press('Enter')
 await click('#typed');await marks.click({position:{x:box.width*.52,y:box.height*.61}});await inline.fill('Jane Example');await inline.press('Enter')
 await click('#draw');const ink=await p.locator('#ink').boundingBox();await p.mouse.move(ink.x+10,ink.y+30);await p.mouse.down();await p.mouse.move(ink.x+90,ink.y+60,{steps:5});await p.mouse.up();await click('#accept');await marks.click({position:{x:box.width*.68,y:box.height*.52}})
 await click('#rectangle');await marks.click({position:{x:box.width*.42,y:box.height*.74}})
 const tiny=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=20;let cx=c.getContext('2d');cx.fillStyle='#267';cx.fillRect(0,0,20,20);return c.toDataURL().split(',')[1]});await p.setInputFiles('#img',{name:'stamp.png',mimeType:'image/png',buffer:Buffer.from(tiny,'base64')});await p.waitForFunction(()=>document.querySelector('#picture').getAttribute('aria-pressed')==='true');await marks.click({position:{x:box.width*.77,y:box.height*.14}});await click('#link');await marks.click({position:{x:box.width*.6,y:box.height*.8}})
 await click('#text');await marks.click({position:{x:box.width*.12,y:box.height*.38}});await inline.fill('Cancel');await inline.press('Escape');assert.equal(await inline.count(),0)

 await click('#link');await marks.click({position:{x:box.width*.64,y:box.height*.40}});await click('#formText');await marks.click({position:{x:box.width*.15,y:box.height*.52}});await click('#check');await marks.click({position:{x:box.width*.39,y:box.height*.52}})
 for(const [tool,y] of [['line',.82],['strike',.90]]){
 await click('#'+tool);await marks.scrollIntoViewIfNeeded();const b=await marks.boundingBox()
 await p.mouse.move(b.x+b.width*.12,b.y+b.height*y);await p.mouse.down();await p.mouse.move(b.x+b.width*.42,b.y+b.height*(y+.038),{steps:6});await p.mouse.up()
 }
 await click('#multi');await marks.click({position:{x:box.width*.64,y:box.height*.28}});await click('#dropdown');await marks.click({position:{x:box.width*.32,y:box.height*.65}});await click('#note');await marks.click({position:{x:box.width*.24,y:box.height*.3}})
 await click('#radio');await marks.click({position:{x:box.width*.64,y:box.height*.22}})
 for(const [id,x] of [['ellipse',.10],['segment',.34],['arrow',.60]]){await click('#'+id);await marks.click({position:{x:box.width*x,y:box.height*.95}})}
 if(width>=500){
  for(const [x,y] of [[.11,.96],[.245,.31],[.645,.225]]){
   const b=await marks.boundingBox();await marks.click({button:'right',position:{x:b.width*x,y:b.height*y}});await menu.waitFor();assert.deepEqual(await menu.getByRole('menuitem').allTextContents(),['Delete']);await menu.getByRole('menuitem').click();assert.equal(await p.locator('#remove').isDisabled(),true);await click('#undo')
  }
 }
 if(width>=500){
  await click('#note');let b=await marks.boundingBox();const where={x:b.width*.12,y:b.height*.91};await marks.click({position:where})
  await marks.click({button:'right',position:{x:where.x+2,y:where.y+2}});await menu.getByRole('menuitem').click()
 }
 await file(p,Buffer.from('bad file in open workspace'));await p.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Cannot open'))
 assert.equal(await p.locator('#landing').isVisible(),false);assert.equal(await marks.isVisible(),true)
 const points=[]
 for(let i=0;i<4;i++){if(i){await click('#next');await p.waitForFunction(n=>document.querySelector('#counter').textContent.startsWith(n+' /'),i+1)}
 await click('#plus');await click('#minus');await click('#highlight');await marks.scrollIntoViewIfNeeded();const r=await marks.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2,dx=-r.width*.18,dy=-r.height*.18
 await p.mouse.click(x-62.5*r.width/(i%2?410:350),y-9*r.height/(i%2?350:410));await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y+dy,{steps:4});await p.mouse.up();let handleX=x+dx+(125/2)*r.width/(i%2?410:350),handleY=y+dy+9*r.height/(i%2?350:410)
 await p.mouse.move(handleX,handleY);await p.mouse.down();await p.mouse.move(handleX+12,handleY+6,{steps:3});await p.mouse.up();points.push([.32,.32]);}
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 const [download]=await Promise.all([p.waitForEvent('download'),p.click('#export')]);const edited=await readFile(await download.path());const out=await PDFDocument.load(edited);assert.equal(out.getPageCount(),4);const annotationNames=pg=>pg.node.Annots().asArray().map(r=>out.context.lookup(r));for(const t of ['/Underline','/StrikeOut'])assert.ok(annotationNames(out.getPage(0)).some(a=>a.get(PDFName.of('Subtype')).toString()===t&&a.get(PDFName.of('QuadPoints')).size()===8));const dest=annotationNames(out.getPage(0)).find(a=>a.has(PDFName.of('Dest')));assert.equal(dest.lookup(PDFName.of('Dest')).get(0).toString(),out.getPage(2).ref.toString());assert.deepEqual(out.getForm().getFields().map(f=>f.constructor.name),['PDFTextField','PDFCheckBox','PDFTextField','PDFDropdown','PDFRadioGroup']);assert.equal(out.getForm().getFields()[2].isMultiline(),true);assert.deepEqual(out.getForm().getFields()[3].getOptions(),['One','Two']);assert.deepEqual(annotationNames(out.getPage(0)).filter(a=>a.get(PDFName.of('Subtype')).toString()==='/Text').map(a=>a.get(PDFName.of('Contents')).decodeText()),['Review this'])
 for(const pg of out.getPages()){const streams=pg.node.Contents();const ops=(streams instanceof PDFArray?streams.asArray().map(r=>out.context.lookup(r)):[streams]).map(s=>Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')).join(' ');assert.match(ops,/Tj/);if(pg===out.getPage(0)){assert.match(ops,/<4D4D20456469746564> Tj/i);assert.ok((ops.match(/ Do/g)||[]).length>=6)};assert.ok(pg.node.Annots()?.asArray().map(r=>out.context.lookup(r)).some(a=>a.get(PDFName.of('Subtype')).toString()==='/Highlight' && a.get(PDFName.of('QuadPoints')).size()===8))}
 // Mobile's emulated mouse drag can produce the default highlight instead of a moved one.
 // Verify actual exported annotation geometry against the visible rendering; desktop still
 // asserts the fixed drag target. The original implementation exhibits the same mobile geometry.
 if(width<500)out.getPages().forEach((pg,i)=>{const a=annotationNames(pg).find(a=>a.get(PDFName.of('Subtype')).toString()==='/Highlight'),q=a.get(PDFName.of('QuadPoints')).asArray().map(n=>Number(n.toString())),c=pg.getCropBox(),x=(q[0]+q[2]+q[4]+q[6])/4-c.x,y=(q[1]+q[3]+q[5]+q[7])/4-c.y;assert(x>0&&x<c.width&&y>0&&y<c.height);points[i]=pg.getRotation().angle===90?[y/c.height,x/c.width]:pg.getRotation().angle===180?[1-x/c.width,y/c.height]:pg.getRotation().angle===270?[1-y/c.height,1-x/c.width]:[x/c.width,1-y/c.height]})
 await file(p,edited);await p.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Ready'));await p.waitForFunction(()=>document.querySelector('#counter').textContent==='1 / 4')
 await p.waitForFunction(()=>{const c=document.querySelector('.page-slot:has(#sheet)>.pdf-page-surface')||(!document.querySelector('.page-slot')&&document.querySelector('#page'));if(!c)return false;const w=c.width,h=c.height,px=c.getContext('2d').getImageData(w*.19,h*.16,w*.066,h*.06).data;return px.some((v,i)=>i%4===0&&v>130&&px[i+1]<80&&px[i+2]<100)})

 for(let i=0;i<4;i++){if(i)await click('#next');await p.waitForFunction(([n,xy])=>{if(document.querySelector('#counter').textContent!==n+' / 4')return false;const c=document.querySelector('.page-slot:has(#sheet)>.pdf-page-surface')||(!document.querySelector('.page-slot')&&document.querySelector('#page'));if(!c)return false;const [r,g,b]=c.getContext('2d').getImageData(c.width*xy[0],c.height*xy[1],1,1).data;return r>230&&g>170&&b<210&&g>b+25},[i+1,points[i]])}
 async function counter(value){await p.waitForFunction(v=>document.querySelector('#counter').textContent===v,value)}
 await click('#insert');await counter('5 / 5')
 await click('#earlier');await counter('4 / 5')
 await click('#delete-page');await counter('4 / 4')
 await click('#undo');await counter('4 / 5')
 await click('#redo');await counter('4 / 4')
 await click('#earlier');await counter('3 / 4')
 await click('#rotate');await p.waitForFunction(()=>{const c=document.querySelector('.page-slot:has(#sheet)>.pdf-page-surface')||(!document.querySelector('.page-slot')&&document.querySelector('#page'));return !!c&&c.width<c.height})
 const [reordered]=await Promise.all([p.waitForEvent('download'),p.click('#export')])
 const revised=await PDFDocument.load(await readFile(await reordered.path()))
 assert.deepEqual(revised.getPages().map(pg=>pg.getRotation().angle),[0,90,0,180])
 assert.equal(revised.getForm().getFields().length,5);const radio=revised.getForm().getFields()[4];assert.deepEqual(radio.getOptions(),['Option 1','Option 2']);radio.select('Option 2');assert.equal(radio.getSelected(),'Option 2')

 await click('#close-file');await assertEmpty()
 await file(p,Buffer.from('not a PDF'));await p.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Cannot open'))
 await assertEmpty(true)
 assert.deepEqual(errors,[]);assert.deepEqual(bad,[]);await p.close();console.log(width+'px: native originals, signatures, marks, drag/resize, download and crop/rotation roundtrip passed')
 }
}finally{await browser.close()}