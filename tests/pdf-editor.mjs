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
 const p=await browser.newPage({viewport:{width,height:900}});p.setDefaultTimeout(12000)
 const errors=[],bad=[];p.on('pageerror',e=>errors.push(String(e)));p.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==new URL(base).origin||r.method()!=='GET'))bad.push(r.method()+' '+r.url())})
 p.on('console',m=>{if(m.type()==='error')console.log(m.text())});p.on('requestfailed',r=>console.log(r.url(),r.failure()));p.on('dialog',d=>d.accept());await p.goto(base);await p.locator('a[href="./tools/pdf-editor/"]').click()
 const file=(page,buffer)=>page.setInputFiles('#file',{name:'fixture.pdf',mimeType:'application/pdf',buffer})
 await p.waitForFunction(()=>typeof document.querySelector('#file').onchange==='function');await file(p,fixture);await p.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Ready'))
 const marks=p.locator('#marks')
 await p.fill('#words','Reviewed');await p.click('#text');await marks.press('ArrowDown');await p.click('#remove');assert.equal(await p.locator('#remove').isDisabled(),true);await p.click('#undo');await p.click('#redo')
 await p.click('#typed');await p.click('#draw');const ink=await p.locator('#ink').boundingBox();await p.mouse.move(ink.x+10,ink.y+30);await p.mouse.down();await p.mouse.move(ink.x+90,ink.y+60,{steps:5});await p.mouse.up();await p.click('#accept')
 await p.click('#rectangle');await p.click('#text')
 const tiny=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=20;let cx=c.getContext('2d');cx.fillStyle='#267';cx.fillRect(0,0,20,20);return c.toDataURL().split(',')[1]});await p.setInputFiles('#img',{name:'stamp.png',mimeType:'image/png',buffer:Buffer.from(tiny,'base64')});await p.waitForTimeout(100)
 const points=[]
 for(let i=0;i<4;i++){if(i){await p.click('#next');await p.waitForFunction(n=>document.querySelector('#counter').textContent.startsWith(n+' /'),i+1)}
 await p.click('#plus');await p.click('#minus');await p.click('#highlight');await marks.scrollIntoViewIfNeeded();const r=await marks.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2,dx=-r.width*.18,dy=-r.height*.18
 await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y+dy,{steps:4});await p.mouse.up();let handleX=x+dx+(125/2)*r.width/(i%2?410:350),handleY=y+dy+9*r.height/(i%2?350:410)
 await p.mouse.move(handleX,handleY);await p.mouse.down();await p.mouse.move(handleX+12,handleY+6,{steps:3});await p.mouse.up();points.push([.32,.32]);}
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 const [download]=await Promise.all([p.waitForEvent('download'),p.click('#export')]);const edited=await readFile(await download.path());const out=await PDFDocument.load(edited);assert.equal(out.getPageCount(),4)
 for(const pg of out.getPages()){const streams=pg.node.Contents();const ops=(streams instanceof PDFArray?streams.asArray().map(r=>out.context.lookup(r)):[streams]).map(s=>Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')).join(' ');assert.match(ops,/Tj/);assert.match(ops,/ Do/)}
 await file(p,edited);await p.waitForFunction(()=>document.querySelector('#counter').textContent==='1 / 4')
 for(let i=0;i<4;i++){if(i)await p.click('#next');await p.waitForFunction(([n,xy])=>{if(document.querySelector('#counter').textContent!==n+' / 4')return false;const c=document.querySelector('#page');const [r,g,b]=c.getContext('2d').getImageData(c.width*xy[0],c.height*xy[1],1,1).data;return r>230&&g>170&&b<210&&g>b+25},[i+1,points[i]])}
 assert.deepEqual(errors,[]);assert.deepEqual(bad,[]);await p.close();console.log(width+'px: native originals, signatures, marks, drag/resize, download and crop/rotation roundtrip passed')
 }
}finally{await browser.close()}