import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {PDFDocument,PDFName,PDFRawStream} from 'pdf-lib'
const home=new URL(process.argv[2]||'http://127.0.0.1:5194/'),origin=home.origin
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
try{
for(const width of [1280,390,320]){
 const ctx=await browser.newContext({viewport:{width,height:840},hasTouch:width<600,permissions:['camera']})
 try{
 const page=await ctx.newPage(),errors=[],foreign=[]
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==origin||r.method()!=='GET'))foreign.push(r.method()+' '+r.url())})
 await page.goto(home.href);await page.locator('#tool-search').fill('scanner');await page.getByRole('link',{name:/Document Scanner/}).click()
 assert.equal(page.url(),new URL('tools/document-scanner/',home).href);await page.getByRole('heading',{name:'Document Scanner',exact:true}).waitFor()
 await page.waitForFunction(()=>typeof document.querySelector('#files').onchange==='function'&&!document.querySelector('#pick').disabled)
 const data=await page.evaluate(()=>[0,1].map(n=>{const c=document.createElement('canvas');c.width=n?500:1200;c.height=n?800:900;const g=c.getContext('2d');g.fillStyle=n?'#ef403e':'#f6edd0';g.fillRect(0,0,c.width,c.height);g.fillStyle='#19273c';g.font='44px sans-serif';g.fillText('Synthetic page '+n,45,95);return c.toDataURL('image/png').split(',')[1]}))
 await page.locator('#files').setInputFiles(data.map((b,i)=>({name:'page'+i+'.png',mimeType:'image/png',buffer:Buffer.from(b,'base64')})))
 await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('2 pages added'))
 await page.getByRole('button',{name:'Page 1',exact:true}).click()
 await page.waitForFunction(()=>document.querySelector('#edit-title').textContent.endsWith('1')&&!document.querySelector('#rotate').disabled)
 await page.getByRole('button',{name:'Refine edges',exact:true}).click();const corner=page.getByRole('button',{name:'Top left crop corner'});await corner.focus();await corner.press('Shift+ArrowRight');await corner.press('Shift+ArrowDown')
 assert.notEqual(await page.locator('#polygon').getAttribute('points'),'0,0 100,0 100,100 0,100')
 await page.getByRole('button',{name:'Rotate 90°'}).click();await page.getByRole('button',{name:'Apply edges'}).click();await page.getByRole('button',{name:'Filters',exact:true}).click();await page.getByRole('button',{name:'High contrast'}).click()
 await page.getByRole('button',{name:'Reorder'}).click();await page.getByRole('button',{name:'Move later'}).click();await page.getByRole('button',{name:'Apply order'}).click();await page.getByRole('button',{name:'Page 2',exact:true}).waitFor()
 await page.getByRole('button',{name:'Scan next page'}).click();await page.waitForFunction(()=>!document.querySelector('#capture').disabled)
 await page.evaluate(()=>{window.testTrack=document.querySelector('#video').srcObject.getVideoTracks()[0]})
 await page.locator('#quick').uncheck();await page.getByRole('button',{name:'Capture page'}).click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Page captured'))
 assert.equal(await page.evaluate(()=>window.testTrack.readyState),'ended');assert.equal(await page.locator('#count').textContent(),'3 pages')
 const pdfPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Download PDF'}).click();const dl=await pdfPromise;assert.equal(dl.suggestedFilename(),'HueKit-scan.pdf')
 const doc=await PDFDocument.load(await readFile(await dl.path()));assert.equal(doc.getPageCount(),3)
 const colors=[];for(const p of doc.getPages()){
   const x=p.node.Resources().lookup(PDFName.of('XObject'));const refs=x.entries();assert.equal(refs.length,1);const im=doc.context.lookup(refs[0][1]);assert.ok(im instanceof PDFRawStream);assert.equal(im.dict.get(PDFName.of('Filter')).toString(),'/DCTDecode')
   const sample=await page.evaluate(async jpg=>{const im=new Image();im.src='data:image/jpeg;base64,'+jpg;await im.decode();const c=document.createElement('canvas');c.width=c.height=1;const g=c.getContext('2d');g.drawImage(im,Math.floor(im.width/2),Math.floor(im.height/2),1,1,0,0,1,1);return {rgb:[...g.getImageData(0,0,1,1).data].slice(0,3),w:im.width,h:im.height}},Buffer.from(im.getContents()).toString('base64'));colors.push(sample)
 }
 assert.ok(colors[0].rgb[0]>colors[0].rgb[1]*2);assert.equal(colors[0].h,800);assert.ok(colors[1].h>colors[1].w&&colors[1].h>=1000);assert.ok(Math.max(...colors[1].rgb)-Math.min(...colors[1].rgb)<3);assert.ok(colors[2].w>0)
 await page.getByRole('button',{name:'Delete page'}).click();await page.waitForFunction(()=>document.querySelector('#count').textContent==='2 pages')
 await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Denied','NotAllowedError')}});await page.getByRole('button',{name:'Scan next page'}).click();await page.getByRole('status').filter({hasText:'was not allowed'}).waitFor()
 assert.ok(await page.getByRole('button',{name:'Add images'}).isEnabled());assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 assert.deepEqual(errors,[]);assert.deepEqual(foreign,[]);console.log('Scanner '+width+'px: catalog, permission fallback, camera capture/stop, four corners, cleanup, reorder/delete and parsed 3-page image PDF passed')
 }finally{await ctx.close()}
}
}finally{await browser.close()}
