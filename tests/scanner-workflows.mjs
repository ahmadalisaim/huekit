// Usage: node tests/scanner-workflows.mjs http://127.0.0.1:4173/huekit/
// Set WORKFLOW_DIST to test an isolated production build on a random loopback port.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {resolve,extname,sep} from 'node:path'
import {createHash} from 'node:crypto'
import {chromium,webkit} from 'playwright'
import {PDFDocument} from 'pdf-lib'
let home=new URL(process.argv[2]||'http://127.0.0.1:4173/'),server
if(process.env.WORKFLOW_DIST){
 const root=resolve(process.env.WORKFLOW_DIST)
 server=createServer(async(req,res)=>{try{
   const u=new URL(req.url,'http://127.0.0.1'),path=u.pathname
   if(!path.startsWith('/huekit/')||req.method!=='GET')throw Error()
   const file=resolve(root,'.'+path.slice(7)+(path.endsWith('/')?'index.html':''))
   if(!file.startsWith(root+sep))throw Error()
   const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm','.svg':'image/svg+xml','.json':'application/json','.woff2':'font/woff2'}
   const b=await readFile(file);res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'});res.end(b)
 }catch{res.writeHead(404);res.end()}})
 await new Promise(r=>server.listen(0,'127.0.0.1',r)); home=new URL('http://127.0.0.1:'+server.address().port+'/huekit/')
}
const browser=process.env.WORKFLOW_WEBKIT?await webkit.launch():await chromium.launch({channel:'msedge'})
try{for(const width of (process.env.WORKFLOW_WIDTH?[Number(process.env.WORKFLOW_WIDTH)]:process.env.WORKFLOW_WEBKIT?[390]:[1280,320])){
 const ctx=await browser.newContext({viewport:{width,height:840},hasTouch:width<600,acceptDownloads:true})
 try{
 const page=await ctx.newPage(),downloads=[],external=[],errors=[]
 page.on('download',d=>downloads.push(d));page.on('pageerror',e=>errors.push(e.message))
 page.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==home.origin||r.method()!=='GET'))external.push(r.method()+' '+r.url())})
 await page.goto(new URL('tools/document-scanner/',home).href)
 await page.waitForFunction(()=>typeof document.querySelector('#files')?.onchange==='function')
 const fixtures=await page.evaluate(()=>['Invoice 4827','Order 9216'].map((msg,i)=>{
   const c=document.createElement('canvas');c.width=1080;c.height=340;const g=c.getContext('2d')
   g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.fillStyle='black';g.font='62px Arial';g.fillText(msg,60,150)
   return c.toDataURL('image/png').split(',')[1]
 }))
 await page.locator('#auto-start').uncheck()
 await page.locator('#files').setInputFiles(fixtures.map((v,i)=>({name:'synthetic-'+i+'.png',mimeType:'image/png',buffer:Buffer.from(v,'base64')})))
 await page.waitForFunction(()=>document.querySelector('#count').textContent==='2 pages'&&!document.querySelector('#save').disabled)
 const ocr=width===1280
 if(ocr)await page.locator('#ocr-enable').check()
 if(!ocr)await page.getByRole('button',{name:'Rotate',exact:true}).click()
 const manual=page.waitForEvent('download',{timeout:150000});await page.locator('#save').click()
 const src=await readFile(await (await manual).path()),digest=createHash('sha256').update(src).digest('hex')
 const input=await PDFDocument.load(src);assert.equal(input.getPageCount(),2)
 const dims=input.getPages().map(p=>p.getSize())
 if(!ocr)assert.notDeepEqual(dims[0],dims[1])
 await page.locator('.workflow-menu summary').click()
 const active=()=>page.frameLocator('.wf-stage iframe')
 const open=async target=>{const before=downloads.length;await page.locator('[data-workflow="'+target+'"]').click();await page.getByRole('button',{name:'Back to scan',exact:true}).waitFor({timeout:30000}).catch(async e=>{throw Error(target+' '+JSON.stringify(await page.evaluate(()=>({status:document.querySelector('#export-state').textContent,bar:document.querySelector('.wf-bar')?.textContent,url:document.querySelector('.wf-stage iframe')?.contentWindow?.location?.href,api:typeof document.querySelector('.wf-stage iframe')?.contentWindow?.HueKitWorkflowReceive,body:document.querySelector('.wf-stage iframe')?.contentDocument?.querySelector('#status')?.textContent})))+' '+errors.join('; ')+' '+e.message)});assert.equal(downloads.length,before);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))}
 const back=async cancelFirst=>{await page.getByRole('button',{name:'Back to scan',exact:true}).click()
   if(cancelFirst){await page.locator('.wf-leave').getByRole('button',{name:'Cancel',exact:true}).click();await page.locator('.wf-stage iframe').waitFor();await page.getByRole('button',{name:'Back to scan',exact:true}).click()}
   await page.getByRole('button',{name:'Continue anyway'}).click();await page.locator('.wf-stage').waitFor({state:'detached'});assert.equal(await page.locator('#count').textContent(),'2 pages')
 }
 for(const target of ['pdf-editor','merge-pdf-images','reduce-pdf-size','protect-pdf']){
  console.log(width+" opening "+target);await open(target);const frame=active()
  if(target==='pdf-editor'){
   assert.equal(await frame.locator('#name').textContent(),'HueKit-scan.pdf');assert.match(await frame.locator('#counter').textContent(),/1\s*\/\s*2/)
   if(ocr){await frame.locator('#find-query').fill('4827');await frame.locator('#find-results button').first().waitFor({timeout:60000})}
   await frame.locator('#highlight').click();await frame.locator('#marks').click({position:{x:28,y:32}})
   const wait=page.waitForEvent('download');await frame.locator('#export').click();const out=await PDFDocument.load(await readFile(await(await wait).path()));assert.deepEqual(out.getPages().map(p=>p.getSize()),dims);assert.ok(out.getPages().some(p=>p.node.Annots()?.asArray().some(ref=>String(out.context.lookup(ref)).includes('/Highlight'))),'highlight survives actual edited export')
  }else if(target==='merge-pdf-images'){
   assert.match(await frame.locator('#count').textContent(),/1 file.*2 pages/)
   await frame.locator('#view-pages').click();assert.equal(await frame.locator('#pages-list img,#pages-list canvas').count()>0,true)
  }else{
   const got=await frame.locator('#file').evaluate(async el=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',await el.files[0].arrayBuffer()))].map(x=>x.toString(16).padStart(2,'0')).join(''));assert.equal(got,digest)
   if(target==='protect-pdf'){assert.equal(await frame.locator('#settings').isEnabled(),true);assert.equal(await frame.locator('#run').isEnabled(),false)}
   else {assert.equal(await frame.locator('#run').isEnabled(),true)}
  }
  await back(target==='pdf-editor')
 }
 const failing='**/tools/protect-pdf/index.html'
 await page.route(failing,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Unavailable test tool</title>'}))
 await page.locator('[data-workflow="protect-pdf"]').click();await page.waitForFunction(()=>document.querySelector('#export-state').textContent.includes('still here'),null,{timeout:100000});await page.unroute(failing)
 assert.equal(await page.locator('#count').textContent(),'2 pages')
 assert.ok(!page.url().includes('HueKit-scan'));assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('HueKit-scan')))
 await page.reload();await page.locator('#landing').waitFor();assert.equal(await page.locator('.wf-stage').count(),0)
 assert.deepEqual(errors,[]);assert.deepEqual(external,[])
 console.log(width+'px: all 4 destinations open, identical bytes, no automatic downloads, cancel/failure preserve source, reload clears. '+(ocr?'OCR remained searchable.':'Rotated page dimensions retained.'))
 }finally{await ctx.close()}
}}finally{await browser.close();if(server)await new Promise(r=>server.close(r))}
