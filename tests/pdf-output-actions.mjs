import assert from 'node:assert/strict'
import {chromium,webkit} from 'playwright'
import {PDFDocument} from 'pdf-lib'
import {createServer} from 'vite'
let server,browser
try{
 let home=process.argv[2];if(!home){server=await createServer({base:'/huekit/',server:{host:'127.0.0.1',port:0}});await server.listen();home=server.resolvedUrls.local[0]}
 browser=process.env.WORKFLOW_WEBKIT?await webkit.launch():await chromium.launch({channel:'msedge'})
 for(const width of (process.env.WORKFLOW_WEBKIT?[390]:[1280,320])){
 const ctx=await browser.newContext({viewport:{width,height:840},acceptDownloads:true});const p=await ctx.newPage();p.setDefaultTimeout(45000)
 const errors=[],external=[];let downloads=0;p.on('pageerror',e=>errors.push(e.message));p.on('download',()=>downloads++);ctx.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==new URL(home).origin||r.method()!=='GET'))external.push(r.url())})
 const doc=await PDFDocument.create();for(let i=0;i<2;i++){const pg=doc.addPage([210,300]);pg.drawText('Synthetic local text '+i,{x:20,y:150,size:13})}
 const fixture={name:'fixture.pdf',mimeType:'application/pdf',buffer:Buffer.from(await doc.save())}
 const go=async id=>p.goto(new URL('tools/'+id+'/',home).href)
 const menu=()=>p.locator('.hk-open-result:visible')
 const open=async target=>{const before=downloads;await menu().first().click();await p.locator('.hk-result-chooser').getByRole('button',{name:target,exact:true}).click();await p.locator('.wf-stage iframe').waitFor({timeout:60000});assert.equal(downloads,before);return p.frameLocator('.wf-stage iframe')}
 const back=async()=>{await p.locator('.wf-bar button').filter({hasText:'Back to'}).click();await p.locator('.wf-leave').getByRole('button',{name:'Continue anyway'}).click();await p.locator('.wf-stage').waitFor({state:'detached'})}
 await go('pdf-editor');await p.locator('#file:enabled').setInputFiles(fixture);await p.locator('#status').filter({hasText:'Ready'}).waitFor()
 await p.locator('#text').click();await p.locator('#marks').click({position:{x:50,y:80}});await p.locator('#inline-text').fill('Result action marker');await p.locator('#inline-text').press('Enter')
 let f=await open('Reduce PDF Size');await f.locator('#run:enabled').waitFor();let out=Buffer.from(await f.locator('#file').evaluate(async el=>Array.from(new Uint8Array(await el.files[0].arrayBuffer()))));assert.equal((await PDFDocument.load(out)).getPageCount(),2);assert.notDeepEqual(out,fixture.buffer);await back();await menu().waitFor()
 await go('merge-pdf-images');await p.locator('#files').setInputFiles([fixture,fixture]);await p.locator('#merge:enabled').waitFor();f=await open('Split PDF');await f.locator('#count').filter({hasText:'4 pages'}).waitFor();await back()
 await go('hue-pdf');await p.locator('#file').setInputFiles(fixture);await p.locator('#download:enabled').waitFor();f=await open('PDF Editor');await f.locator('#status').filter({hasText:'Ready'}).waitFor();assert.match(await f.locator('#name').textContent(),/recolored/);await back()
 await go('reduce-pdf-size');const jpg=Buffer.from(await p.evaluate(()=>{const c=document.createElement('canvas');c.width=1800;c.height=2400;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);let seed=1;for(let i=0;i<90000;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;g.fillStyle='rgb('+[seed&255,(seed>>8)&255,(seed>>16)&255].join(',')+')';g.fillRect(seed%1800,(seed>>>9)%2400,4,4)}return c.toDataURL('image/jpeg',1).split(',')[1]}),'base64');const d=await PDFDocument.create(),im=await d.embedJpg(jpg);d.addPage([612,792]).drawImage(im,{x:0,y:0,width:612,height:792});for(let i=0;i<24;i++)d.addPage([210,300]).drawText('Synthetic selectable text '+i);const photo=Buffer.from(await d.save({useObjectStreams:false}))
 await p.locator('#file').setInputFiles({name:'photo.pdf',mimeType:'application/pdf',buffer:photo});await p.locator('input[value=small]').check();await p.locator('#run').click();await menu().waitFor({timeout:90000});f=await open('PDF Editor');await f.locator('#status').filter({hasText:'Ready'}).waitFor();assert.match(await f.locator('#name').textContent(),/smaller/);await back()
 assert.equal(downloads,0);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await ctx.close();console.log(width+'px: edited, merged, recolored and reduced PDF result transfer without downloading passed')
 }
}finally{await browser?.close();await server?.close()}
