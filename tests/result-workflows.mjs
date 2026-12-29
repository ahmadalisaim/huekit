// Targeted manual result handoff checks. Set WORKFLOW_DIST to an isolated build
// path, or pass an already-built site URL to exercise deployment instead.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve,extname,sep} from 'node:path'
import {readFile} from 'node:fs/promises'
import {chromium,webkit} from 'playwright'
import {PDFDocument} from 'pdf-lib'
let home=process.argv[2]&&new URL(process.argv[2]),server
if(!home){
 const root=resolve(process.env.WORKFLOW_DIST||'dist')
 server=createServer(async(req,res)=>{try{
   const u=new URL(req.url,'http://127.0.0.1'),path=u.pathname
   if(!path.startsWith('/huekit/')||req.method!=='GET')throw Error()
   const file=resolve(root,'.'+path.slice(7)+(path.endsWith('/')?'index.html':''))
   if(!file.startsWith(root+sep))throw Error()
   const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm','.svg':'image/svg+xml','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp'}
   const b=await readFile(file);res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'});res.end(b)
 }catch{res.writeHead(404);res.end()}})
 await new Promise(r=>server.listen(0,'127.0.0.1',r));home=new URL('http://127.0.0.1:'+server.address().port+'/huekit/')
}
const browser=process.env.WORKFLOW_WEBKIT?await webkit.launch():await chromium.launch({channel:'msedge'})
try{
 for(const width of (process.env.WORKFLOW_WEBKIT?[390]:[1280,320])){
 const ctx=await browser.newContext({viewport:{width,height:840},hasTouch:width<600,acceptDownloads:true})
 try{
 const page=await ctx.newPage(),downloads=[],external=[],errors=[]
 page.on('download',d=>downloads.push(d));page.on('pageerror',e=>errors.push(e.message))
 page.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==home.origin||r.method()!=='GET'))external.push(r.method()+' '+r.url())})
 await page.addInitScript(()=>localStorage.setItem('theme','dark'))
 const tool=slug=>page.goto(new URL('tools/'+slug+'/',home).href)
 const action=()=>page.locator(page.url().includes('/qr-code-generator/')?'.preview .hk-open-result:visible':'.hk-open-result:visible')
 const open=async(name,source,verify)=>{
   console.log(width+'px opening '+name);const count=downloads.length
   await action().first().click()
   const chooser=page.locator('.hk-result-chooser')
   await chooser.waitFor()
   assert.ok(await chooser.evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().right<=innerWidth))
   await chooser.getByRole('button',{name,exact:true}).click()
   await page.getByRole('button',{name:'Back to '+source,exact:true}).waitFor({timeout:30000}).catch(async e=>{throw Error(name+': '+await page.locator('body').innerText()+' '+errors.join('; ')+' '+e.message)})
   assert.equal(downloads.length,count)
   const frame=page.frameLocator('.wf-stage iframe')
   await verify(frame)
   assert.ok(!page.url().includes('huekit-qr')&&!page.url().includes('test-layout'))
   await page.getByRole('button',{name:'Back to '+source,exact:true}).click()
   await page.locator('.wf-leave').getByRole('button',{name:'Cancel',exact:true}).click()
   await page.getByRole('button',{name:'Back to '+source,exact:true}).click()
   await page.locator('.wf-leave').getByRole('button',{name:'Continue anyway'}).click()
   await page.locator('.wf-stage').waitFor({state:'detached'})
   await action().first().waitFor()
 }
 await tool('qr-code-generator');await page.locator('.preview .hk-result-actions').waitFor({state:'attached'})
 await page.locator('input[name=url]').fill('https://example.com/synthetic')
 await action().waitFor()
 await action().click()
 assert.deepEqual((await page.locator('.hk-result-choices button').evaluateAll(bs=>bs.map(b=>b.getAttribute('aria-label')))).sort(),['Document Scanner','Image Toolkit','Merge PDF & Images','Remove Background','Passport & ID Photo'].sort())
 await page.locator('.hk-result-chooser').getByRole('button',{name:'Cancel'}).click()
 await open('Image Toolkit','QR Code Generator',async f=>{
   assert.match(await f.locator('#items').innerText(),/huekit-qr.png/)
 })
 await open('Remove Background','QR Code Generator',async f=>{
   await f.locator('#work').waitFor();assert.match(await f.locator('#fileinfo').innerText(),/huekit-qr.png/)
 })
 await open('Document Scanner','QR Code Generator',async f=>{
   assert.match(await f.locator('#count').innerText(),/1 page/)
 })
 await open('Merge PDF & Images','QR Code Generator',async f=>{
   assert.match(await f.locator('#count').innerText(),/1 file.*1 page/)
 })
 // A real PDF output created by Split PDF can open in all PDF-compatible tools.
 await tool('split-pdf');await page.waitForFunction(()=>typeof document.querySelector('#file')?.onchange==='function')
 const doc=await PDFDocument.create();doc.addPage([300,400]).drawText('Synthetic workflow fixture',{x:20,y:350});doc.addPage([400,300]).drawText('Page two')
 await page.locator('#file').setInputFiles({name:'test-layout.pdf',mimeType:'application/pdf',buffer:Buffer.from(await doc.save())})
 await page.locator('#generate').waitFor();await page.locator('#generate').click()
 await action().waitFor()
 await action().click()
 assert.deepEqual((await page.locator('.hk-result-choices button').evaluateAll(bs=>bs.map(b=>b.getAttribute('aria-label')))).sort(),['HuePDF','PDF Converter','PDF Editor','Merge PDF & Images','Reduce PDF Size','Protect PDF','Unlock PDF'].sort())
 await page.locator('.hk-result-chooser').getByRole('button',{name:'Cancel'}).click()
 await open('HuePDF','Split PDF',async f=>{await f.locator('#viewer').waitFor();assert.match(await f.locator('#filename').innerText(),/test-layout-selected.pdf/)})
 await open('PDF Converter','Split PDF',async f=>{assert.match(await f.locator('#file-info').innerText(),/1 PDF/)})
 await open('PDF Editor','Split PDF',async f=>{assert.match(await f.locator('#counter').innerText(),/1\s*\/\s*2/)})
 // Existing manual download is still a separate action.
 const d=page.waitForEvent('download');await page.locator('#downloads a').first().click();const output=await PDFDocument.load(await readFile(await(await d).path()))
 assert.equal(output.getPageCount(),2);assert.equal(downloads.length,1)
 assert.deepEqual(errors,[]);assert.deepEqual(external,[])
 console.log(width+'px: manual image and PDF result menus, 7 actual receiver imports, cancel/return, no automatic downloads, split download preserved.')
 }finally{await ctx.close()}
 }
}finally{await browser.close();if(server)await new Promise(r=>server.close(r))}
