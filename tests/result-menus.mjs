import assert from 'node:assert/strict'
import {chromium,webkit} from 'playwright'
import {PDFDocument} from 'pdf-lib'
import {createServer} from 'vite'
let server,browser
try{
 let home=process.argv[2]
 if(!home){server=await createServer({cacheDir:'node_modules/.cache/result-menu-test',server:{host:'127.0.0.1',port:0,watch:null}});await server.listen();home=server.resolvedUrls.local[0]}
 if(!home.endsWith('/'))home+='/'
 browser=process.env.HUEKIT_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'msedge'})
 const ctx=await browser.newContext({viewport:{width:Number(process.env.MENU_WIDTH||390),height:840},acceptDownloads:true});const p=await ctx.newPage();p.setDefaultTimeout(45000)
 if(process.env.MENU_DARK==='1')await p.addInitScript(()=>localStorage.setItem('theme','dark'))
 const errors=[],external=[];let downloads=0
 ctx.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==new URL(home).origin||r.method()!=='GET'))external.push(r.url())})
 p.on('pageerror',e=>errors.push(e.message));p.on('download',()=>downloads++)
 const goto=async slug=>{await p.goto(new URL('tools/'+slug+'/',home).href);await p.waitForFunction(()=>!!document.querySelector('#theme')&&!document.querySelector('#theme').hidden)}
 const menu=()=>p.locator(p.url().includes('/qr-code-generator/')?'.preview .hk-open-result:visible':'.hk-open-result:visible')
 const open=async target=>{const before=downloads;await menu().first().click();await p.locator('.hk-result-chooser').getByRole('button',{name:target,exact:true}).click();await p.locator('.wf-stage iframe').waitFor({state:'visible',timeout:45000});assert.equal(downloads,before);return p.frameLocator('.wf-stage iframe')}
 const back=async()=>{await p.locator('.wf-stage .wf-bar button').click();await p.locator('.wf-stage').getByRole('button',{name:'Continue anyway'}).click();await p.locator('.wf-stage').waitFor({state:'detached'})}
 const checkLayout=async()=>{assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2))}
 await goto('qr-code-generator');await p.locator('.preview .hk-result-actions').waitFor({state:'attached'});assert.equal(await menu().count(),0)
 await p.locator('[name=kind]').selectOption('text');await p.locator('[name=text]').fill('HueKit test QR')
 await menu().first().waitFor().catch(async e=>{throw Error('QR '+JSON.stringify(await p.evaluate(()=>({status:document.querySelector('#status').textContent,png:document.querySelector('#png').hasAttribute('href'),controls:document.querySelector('.hk-result-actions')?.outerHTML})))+' '+errors.join('; ')+' '+e.message)});console.log('QR output ready');let frame=await open('Image Toolkit');await frame.locator('#items li').first().waitFor();assert.match(await frame.locator('#items li').first().innerText(),/huekit-qr\.png/);await back();await p.locator('[name=text]').fill('');assert.equal(await menu().count(),0)
 const png=Buffer.from(await p.evaluate(()=>{const c=document.createElement('canvas');c.width=430;c.height=340;const g=c.getContext('2d');g.fillStyle='#bad6d3';g.fillRect(0,0,430,340);g.fillStyle='#cb482a';g.beginPath();g.ellipse(215,164,92,107,.1,0,2*Math.PI);g.fill();g.fillStyle='#fea42b';g.fillRect(190,54,49,26);return c.toDataURL('image/png').split(',')[1]}),'base64'),img={name:'shape.png',mimeType:'image/png',buffer:png}
 await goto('image-toolkit');await p.locator('#files').setInputFiles(img);await p.locator('#run').click();await menu().first().waitFor();await checkLayout();frame=await open('Document Scanner');await frame.locator('#count').waitFor();assert.match(await frame.locator('#count').innerText(),/1 page/);await back();await p.locator('#format').selectOption('image/jpeg');assert.equal(await menu().count(),0)
 await goto('background-remover');await p.locator('#file').setInputFiles(img);await p.locator('#run').click();await menu().first().waitFor({timeout:150000});await checkLayout();frame=await open('Image Toolkit');assert.match(await frame.locator('#items li').first().innerText(),/shape-cutout\.png/);await back();await p.locator('#bg').selectOption('#ffffff');await menu().first().waitFor()
 const doc=await PDFDocument.create();for(let i=0;i<2;i++){const pg=doc.addPage([210,300]);pg.drawText('Page '+(i+1),{x:20,y:200,size:13})}const pdf={name:'paper.pdf',mimeType:'application/pdf',buffer:Buffer.from(await doc.save())}
 await goto('batch-workspace');await p.locator('#files').setInputFiles([pdf,img]);await p.locator('#pdfAction').selectOption('extract');await p.locator('#run').click();await p.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Finished.'));assert.equal(await menu().count(),2);await checkLayout();frame=await open('PDF Editor');await frame.locator('#canvas').count();await back()
 await goto('pdf-converter');await p.locator('#file').setInputFiles(pdf);await p.locator('#format-toggle').click();await p.locator('[name=fmt][value=png]').check();await p.locator('#run').click();await p.locator('#preview-download').waitFor();assert.equal(await menu().count(),0);await p.locator('[data-preview=converted]').click();await menu().first().waitFor();await p.locator('#next-page').click();frame=await open('Image Toolkit');assert.match(await frame.locator('#items li').first().innerText(),/page-002\.png/);await back();await checkLayout()
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.equal(downloads,0);console.log('PASS five result menus: QR PNG, processed images, cutout PNG, individual mixed batch PDF, selected converter image, no automatic downloads, no external traffic.')
}finally{await browser?.close();await server?.close()}