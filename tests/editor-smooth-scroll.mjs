import assert from 'node:assert/strict'
import {chromium,webkit} from 'playwright'
import {PDFDocument,degrees,rgb} from 'pdf-lib'
const home=process.argv[2]||'http://127.0.0.1:5330/'
const browser=process.env.SCROLL_WEBKIT?await webkit.launch():await chromium.launch({channel:'msedge'})
const doc=await PDFDocument.create()
for(let i=0;i<24;i++){const p=doc.addPage(i%3===0?[380,700]:i%3===1?[560,760]:[600,420]);if(i===7)p.setRotation(degrees(90));p.drawRectangle({x:0,y:0,width:p.getWidth(),height:p.getHeight(),color:rgb(.25,.5,.75)});p.drawText('Section '+i,{x:40,y:100,size:18,color:rgb(1,1,1)})}
const fixture={name:'scroll-fixture.pdf',mimeType:'application/pdf',buffer:Buffer.from(await doc.save())}
try{for(const width of (process.env.EXPECT_FLICKER?[1280]:process.env.SCROLL_WEBKIT?[390]:[1280,320])){
 const page=await browser.newPage({viewport:{width,height:840},hasTouch:width<600});if(width!==1280)await page.addInitScript(()=>localStorage.setItem('theme','dark'))
 await page.goto(new URL('tools/pdf-editor/',home).href);await page.locator('#file:enabled').setInputFiles(fixture);await page.locator('#status').filter({hasText:'Ready'}).waitFor()
 const scroll=async i=>{await page.evaluate(i=>{const sc=document.querySelector('.scroll'),slot=document.querySelector('[data-slot="'+i+'"]');sc.scrollTop+=slot.getBoundingClientRect().top-sc.getBoundingClientRect().top-6},i);await page.waitForFunction(i=>document.querySelector('.thumb[aria-current=true]')?.dataset.index===String(i),i)}
 await scroll(1);await page.waitForTimeout(500)
 await page.evaluate(()=>{const root=document.querySelector('.scroll'),slots=[...root.querySelectorAll('.page-slot')];window.metrics={clears:0,removals:0,identityChanges:0,bad:0,frames:0};const w=window.metrics
 const old=slots.map(s=>s.getBoundingClientRect().top-root.getBoundingClientRect().top+root.scrollTop);let visibleSurfaces=new Map()
 new MutationObserver(list=>{for(const e of list){if(e.type==='attributes'&&e.target.id==='page')w.clears++;for(const n of e.removedNodes){if(n.tagName==='CANVAS'&&e.target.classList.contains('page-slot'))w.removals++}}}).observe(root,{subtree:true,attributes:true,attributeFilter:['width','height'],childList:true})
 window.sample=()=>{const r=root.getBoundingClientRect(),next=new Map();for(const [i,s] of slots.entries()){const p=s.getBoundingClientRect();if(Math.abs(p.top-r.top+root.scrollTop-old[i])>2)w.bad++;if(p.top<r.bottom-30&&p.bottom>r.top+30){const c=s.querySelector(':scope > canvas.pdf-page-surface')||s.querySelector('#page')||s.querySelector(':scope > canvas');if(c){if(visibleSurfaces.has(s)&&visibleSurfaces.get(s)!==c){w.identityChanges++;w.bad++}next.set(s,c);const b=c.getContext('2d').getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data;if(b[3]===0||b[0]>245&&b[1]>245&&b[2]>245)w.bad++}else w.bad++}}visibleSurfaces=next;w.frames++}
 window.sample();window.loop=setInterval(window.sample,30)
 })
 // Real wheel on desktop; scripted scroll at phone width exercises the same scroll listener.
 if(width===1280){await page.locator('.scroll').hover();for(let i=0;i<14;i++){await page.mouse.wheel(0,125);await page.waitForTimeout(45)}}
 else for(let i=0;i<9;i++){await page.locator('.scroll').evaluate(e=>e.scrollTop+=80);await page.waitForTimeout(60)}
 const measured=await page.evaluate(()=>{clearInterval(window.loop);return window.metrics});console.log(width+'px paint and layout metrics',JSON.stringify(measured))
 if(process.env.EXPECT_FLICKER){assert(measured.clears||measured.removals||measured.bad);await page.close();continue}
 assert.equal(measured.identityChanges,0,'A still-visible page must retain its rendered canvas');assert.equal(measured.clears,0,'The active PDF canvas must not reset during scrolling');assert.equal(measured.bad,0,'Visible pages must remain painted in place')
 if(width<600&&!process.env.SCROLL_WEBKIT){await page.locator('.scroll').scrollIntoViewIfNeeded();const box=await page.locator('.scroll').boundingBox(),session=await page.context().newCDPSession(page);const x=Math.round(box.x+box.width/2),y=Math.round(Math.min(780,box.y+box.height-35));const before=await page.locator('.scroll').evaluate(e=>e.scrollTop);await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let i=1;i<=5;i++){await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*35}]});await page.waitForTimeout(30)}await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForFunction(before=>document.querySelector('.scroll').scrollTop>before+30,before);await page.waitForTimeout(700);await session.detach()}
 const stableLayout=()=>page.locator('.scroll').evaluate(root=>[...root.querySelectorAll('.page-slot')].map(s=>[Math.round(s.getBoundingClientRect().top-root.getBoundingClientRect().top+root.scrollTop),Math.round(s.getBoundingClientRect().height)]));const originalLayout=await stableLayout();
 for(const i of [17,1,7]){await scroll(i);const top=await page.locator('.scroll').evaluate(e=>e.scrollTop);await page.locator('[data-slot="'+i+'"][data-ready=true]>.pdf-page-surface').waitFor();await page.waitForTimeout(100);assert.equal(await page.locator('.scroll').evaluate(e=>e.scrollTop),top,'Cold far-page render does not move scroll');assert.deepEqual(await stableLayout(),originalLayout,'Cold pages retain layout on render')}
 const size=await page.locator('[data-slot="7"]').boundingBox();assert(size.width>size.height)
 await page.locator('#find-query').fill('Section 11');await page.locator('.find-result').first().click();await page.locator('.find-hit.active').waitFor()
 await page.locator('#follow-pages').uncheck();assert.equal(await page.locator('.page-slot').count(),0);await page.locator('#follow-pages').check();await scroll(2)
 assert((await page.locator('.page-slot>canvas').count())<=10);console.log(width+'px: rotated pages, Find and continuous toggle stable');await page.close()
 }}finally{await browser.close()}
