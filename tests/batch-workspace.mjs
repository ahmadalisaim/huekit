import assert from 'node:assert/strict'
import {mkdtemp,cp,readFile,rm} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {tmpdir} from 'node:os'
import {chromium,webkit} from 'playwright'
import {build,preview} from 'vite'
import {PDFDocument} from 'pdf-lib'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {unzipSync} from 'fflate'
import {converterResources} from '../tools/pdf-converter/resources.js'
let server,browser,outDir
try{
 let home=process.argv[2]
 if(!home){
  outDir=await mkdtemp(join(tmpdir(),'huekit-batch-test-'));const config={configFile:false,plugins:[converterResources],base:'./',logLevel:'error',build:{outDir,copyPublicDir:false,emptyOutDir:false,rolldownOptions:{input:resolve('tools/batch-workspace/index.html')}},preview:{host:'127.0.0.1',port:0}}
  await build(config);await cp('public/protect-pdf',join(outDir,'protect-pdf'),{recursive:true});await cp('public/hub-mark.svg',join(outDir,'hub-mark.svg'));server=await preview(config);home=server.resolvedUrls.local[0]
 }
 if(!home.endsWith('/'))home+='/'
 const route=new URL('tools/batch-workspace/',home)
 browser=process.env.HUEKIT_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
 const ctx=await browser.newContext({acceptDownloads:true});const p=await ctx.newPage();p.setDefaultTimeout(45000)
 const external=[],errors=[];p.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==route.origin||r.method()!=='GET'))external.push(r.method()+' '+r.url())});p.on('pageerror',e=>errors.push(String(e)))
 let downloads=0;p.on('download',()=>downloads++)
 await p.goto(route.href)
 const doc=await PDFDocument.create();for(const [i,s] of ['alpha document','beta selected'].entries()){const pg=doc.addPage([210+i*20,300]);pg.drawText(s,{x:20,y:200,size:13})}
 const bytes=Buffer.from(await doc.save({useObjectStreams:false})),pdf={name:'paper.pdf',mimeType:'application/pdf',buffer:bytes}
 const png=Buffer.from(await p.evaluate(()=>{const c=document.createElement('canvas');c.width=48;c.height=32;const g=c.getContext('2d');g.fillStyle='red';g.fillRect(0,0,20,20);return c.toDataURL().split(',')[1]}),'base64'),img={name:'sketch.png',mimeType:'image/png',buffer:png}
 const add=(...f)=>p.locator('#files').setInputFiles(f)
 const run=async()=>{await p.locator('#run').click();await p.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Finished.'))}
 const dl=async (locator)=>{const [event]=await Promise.all([p.waitForEvent('download'),locator.click()]);return {name:event.suggestedFilename(),data:await readFile(await event.path())}}
 await add(pdf,img,img,{...pdf,name:'broken.pdf',buffer:Buffer.from('bad')})
 await p.locator('#pdfAction').selectOption('extract');await p.locator('#range').fill('2');await p.locator('#imageFormat').selectOption('image/png');await p.locator('#size').selectOption('50')
 await run();assert.equal(downloads,0);assert.equal(await p.locator('#queue li[data-state="Ready"]').count(),3);assert.equal(await p.locator('#queue li[data-state="Failed"]').count(),1)
 for(const w of [1280,390,320]){await p.setViewportSize({width:w,height:820});for(let theme=0;theme<2;theme++){assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'layout overflow '+w);await p.locator('#theme').click()}}
 const zip=unzipSync((await dl(p.locator('#zip'))).data);assert.deepEqual(Object.keys(zip).sort(),['paper-pages.pdf','sketch-edited-2.png','sketch-edited.png'])
 const zpdf=await getDocument({data:zip['paper-pages.pdf'].slice(),useSystemFonts:true}).promise;assert.equal(zpdf.numPages,1);const zp=await zpdf.getPage(1);assert.equal((await zp.getTextContent()).items.map(x=>x.str).join(''),'beta selected');assert.equal(zp.view[2],230);await zpdf.cleanup();const zi=Buffer.from(zip['sketch-edited.png']);assert.equal(zi.readUInt32BE(16),24);assert.equal(zi.readUInt32BE(20),16)
 const single=await dl(p.locator('.download').first());assert.equal(single.name,'paper-pages.pdf');assert.deepEqual(single.data,Buffer.from(zip['paper-pages.pdf']))
 await p.locator('#queue').getByRole('button',{name:'Remove broken.pdf'}).click();await p.locator('#pdfAction').selectOption('convert');await p.locator('#pdfFormat').selectOption('txt');assert.equal(await p.locator('.download').count(),2);await run()
 assert.match((await dl(p.locator('.download').first())).data.toString(),/alpha document[\s\S]+beta selected/)
 await p.locator('#pdfAction').selectOption('reduce');await p.locator('#level').selectOption('gentle');await run()
 const first=p.locator('#queue li').first();assert(['Ready','Unchanged'].includes(await first.getAttribute('data-state')))
 if(await first.getAttribute('data-state')==='Ready'){const reduced=(await dl(first.locator('.download'))).data;assert(reduced.length<bytes.length);const rd=await getDocument({data:Uint8Array.from(reduced),useSystemFonts:true}).promise;assert.equal(rd.numPages,2);assert.equal((await(await rd.getPage(1)).getTextContent()).items[0].str,'alpha document');await rd.cleanup()}
 await p.locator('#pdfAction').selectOption('protect')
 const secret='Sample only 94 *';assert.equal(await p.locator('#run').isEnabled(),false);await p.locator('#pass').fill(secret);await p.locator('#confirm').fill(secret);await run()
 assert.equal(await first.getAttribute('data-state'),'Ready',await first.innerText());assert.equal(await p.locator('#pass').inputValue(),'')
 const encrypted=(await dl(first.locator('.download'))).data;await assert.rejects(getDocument({data:Uint8Array.from(encrypted)}).promise,e=>e.name==='PasswordException')
 const unlocked=await getDocument({data:Uint8Array.from(encrypted),password:secret,useSystemFonts:true}).promise;assert.equal(unlocked.numPages,2);assert.equal((await(await unlocked.getPage(2)).getTextContent()).items[0].str,'beta selected');await unlocked.cleanup()
 const storage=await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage]));for(const q of ['paper.pdf','sketch.png',secret])assert(!storage.includes(q))
 await p.locator('#clear').click();assert.equal(await p.locator('#work').isVisible(),false);await p.reload();assert.equal(await p.locator('#queue li').count(),0)
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);console.log('PASS mixed PDF/image batch: native PDF page extraction, image dimensions, duplicate ZIP names, individual downloads, partial failure, reuse of ready outputs, text conversion, reduction, opening-password verification, narrow layouts and themes, no network egress or file persistence.')
}finally{await browser?.close();await server?.httpServer.close();if(outDir)await rm(outDir,{recursive:true,force:true})}