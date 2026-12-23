import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium,webkit} from 'playwright'
import {PDFDocument,degrees,decodePDFRawStream} from 'pdf-lib'
import {preview} from 'vite'
const live=process.argv[2];const server=live?null:await preview({preview:{port:0,host:'127.0.0.1'}})
const home=live||'http://127.0.0.1:'+server.httpServer.address().port+'/'
const wk=process.env.HUEKIT_WEBKIT==='1';const browser=wk?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
async function pdf(name,names){
 const d=await PDFDocument.create()
 for(const s of names){const pg=d.addPage([210+s.length,330]);pg.drawText(s,{x:10,y:15});if(s==='Bravo'){pg.setRotation(degrees(90));pg.setCropBox(2,4,190,300)}}
 return {name,mimeType:'application/pdf',buffer:Buffer.from(await d.save())}
}
const first=await pdf('first.pdf',['Alpha','Bravo']),extra=await pdf('extra.pdf',['Charlie','Delta']),last=await pdf('last.pdf',['Echo'])
try{for(const width of [320,390,1280,2048]){
 const ctx=await browser.newContext({hasTouch:width<500,viewport:{width,height:880}}),p=await ctx.newPage(),errors=[],network=[]
 p.setDefaultTimeout(20000);p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==new URL(home).origin||r.method()!=='GET'))network.push(r.url())})
 await p.goto(new URL('tools/merge-pdf-images/',home).href)
 await p.waitForFunction(()=>!document.querySelector('#files').disabled);await p.locator('#files').setInputFiles([first,last]);await p.waitForFunction(()=>!document.querySelector('#merge').disabled)
 assert.equal(await p.locator('#view-files').getAttribute('aria-pressed'),'true');assert.equal(await p.locator('.page-item').count(),0)
 const pages=()=>p.locator('#view-pages').click(),files=()=>p.locator('#view-files').click(),rows=p.locator('.page-item')
 await pages();assert.equal(await rows.count(),3)
 for(const img of await rows.locator('img').all()){await img.scrollIntoViewIfNeeded();await img.evaluate(el=>new Promise((resolve,reject)=>{if(el.complete&&el.naturalWidth)return resolve();const t=setTimeout(()=>reject(Error('thumbnail failed: '+el.alt+' '+el.title)),12000);el.addEventListener('load',()=>{clearTimeout(t);resolve()},{once:true})}))}
 const png={name:'sand.png',mimeType:'image/png',buffer:Buffer.from(await p.evaluate(()=>{const c=document.createElement('canvas');c.width=60;c.height=30;const x=c.getContext('2d');x.fillStyle='#ca3';x.fillRect(0,0,60,30);return c.toDataURL().split(',')[1]}),'base64')}
 const [fc]=await Promise.all([p.waitForEvent('filechooser'),p.getByRole('button',{name:'Insert files after page 1',exact:true}).click()]);await fc.setFiles([png,extra])
 await p.waitForFunction(()=>document.querySelectorAll('.page-item').length===6&&!document.querySelector('#merge').disabled)
 const seq=()=>rows.evaluateAll(rs=>rs.map(r=>r.dataset.key))
 assert.deepEqual(await seq(),['1-0','3-0','4-0','4-1','1-1','2-0'])
 // Same-source reorder, via actual desktop drag or mobile touch-handle drag.
 if(wk)await p.getByRole('button',{name:'Move page 4 earlier'}).click();else if(width>=1280)await rows.nth(3).dragTo(rows.nth(2));else{
   await rows.nth(3).scrollIntoViewIfNeeded();const handle=await rows.nth(3).locator('.handle').boundingBox(),dst=await rows.nth(2).boundingBox(),session=await ctx.newCDPSession(p)
   const start={x:Math.floor(handle.x+handle.width/2),y:Math.floor(handle.y+handle.height/2)},end={x:Math.floor(dst.x+dst.width/2),y:Math.floor(dst.y+dst.height/2)}
   await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[end]});await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await session.detach()
 }
 const moved=['1-0','3-0','4-1','4-0','1-1','2-0'];assert.deepEqual(await seq(),moved);await files();await pages();assert.deepEqual(await seq(),moved)
 const extract=async(expected)=>{
   const [dl]=await Promise.all([p.waitForEvent('download'),p.locator('#merge').click()]);const d=await PDFDocument.load(await readFile(await dl.path()))
   assert.equal(d.getPageCount(),expected.length)
   expected.forEach((s,i)=>{const pg=d.getPage(i);if(s==='img'){assert.equal(pg.getWidth(),841.89);return}
   const content=pg.node.Contents().asArray().map(ref=>Buffer.from(decodePDFRawStream(d.context.lookup(ref)).decode()).toString()).join('');assert.ok(content.toLowerCase().includes(Buffer.from(s).toString('hex')),i+': '+s)
   if(s==='Bravo'){assert.deepEqual(pg.getCropBox(),{x:2,y:4,width:190,height:300});assert.equal(pg.getRotation().angle,90)}})
 }
 await extract(['Alpha','img','Delta','Charlie','Bravo','Echo'])
 await files();await p.getByRole('button',{name:'Remove sand.png'}).click();await p.getByRole('button',{name:'Move up extra.pdf'}).click();await pages()
 assert.deepEqual(await seq(),['4-1','4-0','1-0','1-1','2-0'])
 await rows.first().locator('.handle').focus();await p.keyboard.press('ArrowDown');assert.deepEqual(await seq(),['4-0','4-1','1-0','1-1','2-0'])
 await extract(['Charlie','Delta','Alpha','Bravo','Echo'])
 assert.equal(await p.locator('.page-gap').count(),6);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 // A cancelled gap chooser must not modify the order or affect the next append.
 const [cancelChooser]=await Promise.all([p.waitForEvent('filechooser'),p.getByRole('button',{name:'Insert files before page 1',exact:true}).click()]);await cancelChooser.setFiles([])
 await p.locator('#insert-files').dispatchEvent('cancel')
 assert.deepEqual(await seq(),['4-0','4-1','1-0','1-1','2-0'])
 await p.locator('#files').setInputFiles(last);await p.waitForFunction(()=>document.querySelectorAll('.page-item').length===6)
 const [prepend]=await Promise.all([p.waitForEvent('filechooser'),p.getByRole('button',{name:'Insert files before page 1',exact:true}).click()]);await prepend.setFiles(png);await p.waitForFunction(()=>document.querySelectorAll('.page-item').length===7)
 const [append]=await Promise.all([p.waitForEvent('filechooser'),p.getByRole('button',{name:'Insert files after page 7',exact:true}).click()]);await append.setFiles(last);await p.waitForFunction(()=>document.querySelectorAll('.page-item').length===8)
 assert.deepEqual(await seq(),['6-0','4-0','4-1','1-0','1-1','2-0','5-0','7-0'])
 // The gallery is row-major with a real insertion boundary and move target at each wrap.
 const cols=width>=1200?6:2
 const rects=await rows.evaluateAll(es=>es.map(el=>{const r=el.getBoundingClientRect(),q=el.querySelector('.page-paper').getBoundingClientRect();return {x:r.x,y:r.y,w:q.width,h:q.height}}))
 assert.equal(rects.filter(r=>Math.abs(r.y-rects[0].y)<1).length,cols)
 assert.ok(rects[cols].y>rects[0].y && Math.abs(rects[cols].x-rects[0].x)<1)
 assert.ok(rects[0].h>rects[0].w&&rects[0].w>(width>=1280?130:85))
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 // Start with eight pages; add a one-page source at the row boundary, then move it across that boundary.
 const [edge]=await Promise.all([p.waitForEvent('filechooser'),p.getByRole('button',{name:'Insert files after page '+cols,exact:true}).click()])
 await edge.setFiles(last);await p.waitForFunction(()=>document.querySelectorAll('.page-item').length===9)
 const before=await seq();assert.equal(before[cols],'8-0')
 await rows.nth(cols).scrollIntoViewIfNeeded()
 if(wk)await p.getByRole('button',{name:'Move page '+(cols+1)+' earlier',exact:true}).click()
 else if(width>=1280)await rows.nth(cols).dragTo(rows.nth(cols-1))
 else {
    await rows.nth(cols-1).evaluate(e=>e.scrollIntoView({block:'center'}))
    const a=await rows.nth(cols).locator('.handle').boundingBox(),b=await rows.nth(cols-1).boundingBox(),cdp=await ctx.newCDPSession(p)
    const start={x:Math.floor(a.x+a.width/2),y:Math.floor(a.y+a.height/2)},end={x:Math.floor(b.x+b.width/2),y:Math.floor(b.y+b.height/2)}
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[end]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach()
 }
 const expected=[...before];expected.splice(cols-1,0,expected.splice(cols,1)[0]);assert.deepEqual(await seq(),expected)
 const label={'6-0':'img','4-0':'Charlie','4-1':'Delta','1-0':'Alpha','1-1':'Bravo','2-0':'Echo','5-0':'Echo','7-0':'Echo','8-0':'Echo'}
 await extract(expected.map(k=>label[k]))
 assert.deepEqual(errors,[]);assert.deepEqual(network,[]);console.log((wk?'WebKit ':'Edge ')+width+'px: row-major gallery, wrap insertion/drag, thumbnails, file regroup and parsed exports passed');await ctx.close()
}}finally{await browser.close();if(server)await new Promise(r=>server.httpServer.close(r))}
