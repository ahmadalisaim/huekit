import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium,webkit} from 'playwright'
import {createServer} from 'vite'
import {unzipSync} from 'fflate'
const server=process.argv[2]?null:await createServer({configFile:false,base:'/',optimizeDeps:{noDiscovery:true,include:['fflate'],entries:[]},cacheDir:'node_modules/.cache/image-toolkit-test',server:{watch:null,port:0,host:'127.0.0.1'}});await server?.listen();let browser
try{browser=process.env.HUEKIT_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'msedge'})
 for(const w of [320,390,1280]){const p=await browser.newPage({viewport:{width:w,height:820}}),errors=[],requests=[];p.on('pageerror',e=>errors.push(e.message));const home=process.argv[2]?.replace(/\/$/,'')||'http://127.0.0.1:'+server.httpServer.address().port;p.on('request',r=>{if(/^https?:/.test(r.url())&&(!r.url().startsWith(home+'/')||r.method()!=='GET'))requests.push(r.url())});await p.goto(home+'/tools/image-toolkit/');await p.waitForFunction(()=>!document.querySelector('#choose').disabled)
 const d=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=128;c.height=64;const g=c.getContext('2d');g.fillStyle='red';g.fillRect(0,0,64,64);g.fillStyle='blue';g.fillRect(64,0,64,32);return c.toDataURL().split(',')[1]});const b={name:'test.png',mimeType:'image/png',buffer:Buffer.from(d,'base64')}
 await p.locator('#files').setInputFiles([b,b]);await p.waitForFunction(()=>document.querySelectorAll('#items li').length===2);await p.locator('#crop summary').click();await p.locator('#left').fill('50');await p.locator('#resize').selectOption('percent');await p.locator('#pct').fill('50')
 const run=async()=>{await p.locator('#run').click();await p.waitForFunction(()=>document.querySelectorAll('a.download').length===2)}
 async function sample(){return p.locator('a.download').first().evaluate(async a=>{const blob=await(await fetch(a.href)).blob();const b=await createImageBitmap(blob);const c=document.createElement('canvas');c.width=b.width;c.height=b.height;const g=c.getContext('2d');g.drawImage(b,0,0);return {w:b.width,h:b.height,top:[...g.getImageData(8,4,1,1).data],low:[...g.getImageData(8,b.height-4,1,1).data],type:blob.type,size:blob.size}})}
 let auto=false;const unexpected=()=>{auto=true};p.on('download',unexpected);await run();const first=await sample();assert.equal(first.w,32);assert.equal(first.h,32);assert.deepEqual(first.top,[0,0,255,255]);assert.equal(first.low[3],0);assert.equal(first.type,'image/png')
 for(const mode of [0,1]){assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await p.locator('#theme').click()}assert.equal(auto,false);p.off('download',unexpected)
 const dl=p.waitForEvent('download');await p.locator('#zip').click();const zip=unzipSync(await readFile(await(await dl).path()));assert.deepEqual(Object.keys(zip).sort(),['test-edited-2.png','test-edited.png'])
 await p.locator('#left').fill('0');await p.locator('#resize').selectOption('pixels');await p.locator('#w').fill('40');await p.locator('#h').fill('40');await p.locator('#format').selectOption('image/jpeg');await run();const jpg=await sample();assert.equal(jpg.type,'image/jpeg');assert.equal(jpg.w,40);assert.equal(jpg.h,20)
 await p.locator('#left').fill('50');await run();const white=await sample();assert(white.low.slice(0,3).every(n=>n>245));await p.locator('#quality').evaluate(el=>{el.value='12';el.dispatchEvent(new Event('input',{bubbles:true}))});await run();assert((await sample()).size<white.size)
 await p.locator('#format').selectOption('image/webp');await run();const webp=await sample();assert.equal(webp.type,'image/webp');assert.equal(webp.low[3],0)
 await p.locator('#right').fill('60');await p.locator('#run').click();await p.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('0 of 2'));assert.equal(await p.locator('a.download').count(),0)
 await p.locator('#files').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('bad')});await p.waitForFunction(()=>document.querySelector('#error').textContent.includes('still JPG'));await p.locator('#clear').click()
 const raw=Buffer.from(await p.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=16;const g=c.getContext('2d');g.fillStyle='red';g.fillRect(0,0,16,16);g.fillStyle='blue';g.fillRect(16,0,16,16);return c.toDataURL('image/jpeg',1).split(',')[1]}),'base64')
 const app1=Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000','hex')
 const rotated=Buffer.concat([raw.subarray(0,2),app1,raw.subarray(2)])
 await p.locator('#files').setInputFiles({name:'portrait.jpg',mimeType:'image/jpeg',buffer:rotated})
 await p.locator('#resize').selectOption('original');await p.locator('#format').selectOption('image/png');await p.locator('#left').fill('0');await p.locator('#right').fill('0');await p.locator('#run').click()
 await p.waitForFunction(()=>document.querySelectorAll('a.download').length===1)
 const portrait=await sample();assert.equal(portrait.w,16);assert.equal(portrait.h,32);assert(portrait.top[0]>245);assert(portrait.low[2]>245)
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);await p.close();console.log(w+'px passed: local pixel/alpha, two themes, ZIP, resize, quality, WebP, crop+errors')}
}finally{await browser?.close();await server?.close()}