import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PDFDocument,PDFName} from 'pdf-lib'
import {chromium} from 'playwright'
const home=new URL(process.argv[2]||'http://127.0.0.1:5198/')
const points=[[.14,.12],[.85,.16],[.88,.89],[.10,.82]]
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{for(const [width,height] of [[320,480],[390,844],[700,320],[1280,800]]){
 const p=await browser.newPage({viewport:{width,height},hasTouch:width<1000});const errors=[],external=[]
 try{
 p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==home.origin||r.method()!=='GET'))external.push(r.url())})
 await p.addInitScript(({points})=>{window.seq=0;window.tracks=[];window.cameraCanvases=[]
   window.paint=(kind='paper',clr='#ef4433')=>{const c=document.createElement('canvas');c.width=640;c.height=480;const g=c.getContext('2d');g.fillStyle=kind==='flat'?'#ddd':'#38343d';g.fillRect(0,0,640,480)
    if(kind==='paper'){g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x*640,y*480):g.moveTo(x*640,y*480));g.closePath();g.fillStyle='#f9f8ef';g.fill();g.fillStyle='#333';g.font='19px sans-serif';g.fillText('Synthetic service page',155,130);g.fillStyle=clr;g.fillRect(230,185,170,105)}
    return c}
   navigator.mediaDevices.getUserMedia=async()=>{const colors=['#ef4433','#3399dd','#ddbb33','#33dd66'],c=window.paint('paper',colors[window.seq++%4]);window.cameraCanvases.push(c);const s=c.captureStream(10),track=s.getVideoTracks()[0];window.tracks.push(track);track.requestFrame?.();return s}
 },{points})
 await p.goto(new URL('tools/document-scanner/',home).href);await p.waitForFunction(()=>typeof document.querySelector('#files').onchange==='function');assert.equal(await p.locator('#auto-start').isChecked(),true)
 const state=async loaded=>{assert.equal(await p.locator('#landing').isVisible(),!loaded);assert.equal(await p.locator('#work').isVisible(),loaded);assert.equal(await p.getByRole('button',{name:'Open camera',exact:true}).count(),loaded?0:1);assert.equal(await p.getByRole('button',{name:'Scan next page',exact:true}).count(),loaded?1:0);assert.equal(await p.getByRole('button',{name:'Add images',exact:true}).count(),1);assert.equal(await p.getByRole('checkbox',{name:'Auto-detect edges'}).count(),1);assert.equal(await p.locator('#auto-work').isVisible(),loaded);assert.equal(await p.locator('#auto-start').isVisible(),!loaded);assert.equal(await p.locator('#files').count(),1)}
 await state(false)
 const pickImage=async file=>{const wait=p.waitForEvent('filechooser');await p.getByRole('button',{name:'Add images',exact:true}).click();await (await wait).setFiles(file)}
 const open=async id=>{await p.locator(id).click();await p.waitForFunction(()=>!document.querySelector('#capture').disabled&&document.querySelector('#camera-notice').hidden)
   const g=await p.evaluate(()=>{const box=s=>{const r=document.querySelector(s).getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]};return {v:box('#video'),c:box('#capture'),s:box('#stop'),d:box('#live'),h:innerHeight,w:innerWidth,fit:getComputedStyle(document.querySelector('#video')).objectFit,modal:document.querySelector('#live').matches(':modal')}})
   assert.ok(g.modal&&g.fit==='contain');for(const b of [g.c,g.s,g.v])assert.ok(b[0]>=-.5&&b[1]>=-.5&&b[2]<=g.w+.5&&b[3]<=g.h+.5,JSON.stringify(g));assert.ok(g.c[3]-g.c[1]>=44&&g.c[1]>=g.v[3]&&g.s[3]<=g.v[1]);assert.ok(Math.abs((g.v[0]+g.v[2])/2-g.w/2)<2&&Math.abs((g.v[1]+g.v[3])/2-g.h/2)<2,JSON.stringify(g))}
 const capture=async()=>{await p.locator('#capture').click();await p.waitForFunction(()=>document.querySelector('#live').hidden&&!document.querySelector('#retake').disabled);assert.ok(await p.evaluate(()=>window.tracks.every(t=>t.readyState==='ended')));const b=await p.locator('#next-scan').boundingBox();assert.ok(b.y>=-1&&b.y+b.height<=height+1,'next-scan visible without scrolling')}
 const corners=()=>p.locator('#polygon').getAttribute('points')
 await open('#camera');assert.ok(await p.locator('#quick').isChecked());await p.locator('#quick').uncheck();await capture();await state(true);assert.equal(await p.locator('#count').textContent(),'1 page');const q=(await corners()).split(' ').map(s=>s.split(',').map(Number));for(let i=0;i<4;i++){assert.ok(Math.abs(q[i][0]-points[i][0]*100)<4);assert.ok(Math.abs(q[i][1]-points[i][1]*100)<4)}
 await p.locator('#auto-work').uncheck();await open('#next-scan');assert.equal(await p.locator('#quick').isChecked(),false);await capture();assert.equal(await p.locator('#count').textContent(),'2 pages');assert.equal(await corners(),'0,0 100,0 100,100 0,100');assert.equal(await p.locator('#auto-start').isChecked(),false)
 await p.getByRole('button',{name:'Page 1',exact:true}).click();await p.waitForFunction(()=>document.querySelector('#edit-title').textContent.endsWith('1')&&!document.querySelector('#retake').disabled);const before=await corners()
 await open('#retake');assert.match(await p.locator('#camera-page').textContent(),/Retaking page 1 of 2/);await p.locator('#stop').click();assert.equal(await corners(),before);assert.equal(await p.locator('#count').textContent(),'2 pages')
 await open('#retake');await capture();assert.equal(await p.locator('#count').textContent(),'2 pages');assert.ok((await p.locator('#edit-title').textContent()).endsWith('1'));assert.equal(await corners(),'0,0 100,0 100,100 0,100')
 await p.locator('#finish').click();assert.ok(await p.locator('#export-heading').evaluate(e=>e===document.activeElement));await p.locator('#quality').selectOption('medium');const next=p.waitForEvent('download');await p.locator('#save').click();const dl=await next,doc=await PDFDocument.load(await readFile(await dl.path()));assert.equal(doc.getPageCount(),2)
 const chips=[];for(const sheet of doc.getPages()){const ref=sheet.node.Resources().lookup(PDFName.of('XObject')).entries()[0][1],im=doc.context.lookup(ref);chips.push(await p.evaluate(async jpg=>{const i=new Image();i.src='data:image/jpeg;base64,'+jpg;await i.decode();const c=document.createElement('canvas');c.width=c.height=1;const g=c.getContext('2d');g.drawImage(i,Math.floor(i.width/2),Math.floor(i.height/2),1,1,0,0,1,1);return [...g.getImageData(0,0,1,1).data].slice(0,3)},Buffer.from(im.getContents()).toString('base64')))}
 assert.ok(chips[0][1]>chips[0][0]*2&&chips[1][2]>chips[1][0]*2,JSON.stringify(chips))
 await p.locator('#auto-work').check();const fixture=await p.evaluate(()=>window.paint('flat').toDataURL('image/png').split(',')[1]);await pickImage({name:'ambiguous.png',mimeType:'image/png',buffer:Buffer.from(fixture,'base64')});await p.waitForFunction(()=>document.querySelector('#count').textContent==='3 pages'&&!document.querySelector('#edges').disabled);assert.equal(await corners(),'0,0 100,0 100,100 0,100');assert.match(await p.locator('#flow-note').textContent(),/No clear/);await p.locator('#edges').click();assert.equal(await corners(),'0,0 100,0 100,100 0,100')
 await p.locator('#auto-work').uncheck()
 for(let n=3;n>0;n--){await p.locator('#remove').click();await p.waitForFunction(count=>document.querySelector('#count').textContent===count+' '+(count===1?'page':'pages')&&!document.querySelector('#camera').disabled,n-1)}
 await state(false);assert.equal(await p.locator('#auto-start').isChecked(),false)
 await pickImage({name:'first-image.png',mimeType:'image/png',buffer:Buffer.from(fixture,'base64')});await p.waitForFunction(()=>document.querySelector('#count').textContent==='1 page'&&!document.querySelector('#pick-more').disabled);await state(true);assert.equal(await p.getByRole('checkbox',{name:'Auto-detect edges'}).isChecked(),false);assert.match(await p.locator('#flow-note').textContent(),/off/);
 await p.locator('#auto-work').check();await p.locator('#remove').click();await p.waitForFunction(()=>!document.querySelector('#landing').hidden);await state(false);assert.equal(await p.locator('#auto-start').isChecked(),true)
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log(width+'x'+height+' centered capture and shutter, next page, retake/cancel, auto edges on/off/fallback, correct PDF order, visible control sets, shared picker, delete-last and import-first transitions passed')
 }finally{await p.close()}
}}finally{await browser.close()}
