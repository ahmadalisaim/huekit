// Usage: node desktop/smoke.mjs path/to/huekit.exe (application, NOT installer)
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';
import { PDFDocument,rgb } from 'pdf-lib';
if (process.platform !== 'win32' || !process.argv[2]) throw Error('Provide the built Windows application executable.');
const exe = await fs.realpath(process.argv[2]);
assert(/\.exe$/i.test(exe) && !/setup|install/i.test(path.basename(exe)), 'Use application EXE, not installer');
const cases=['document-scanner','pdf-editor','merge-pdf-images','pdf-converter','reduce-pdf-size','hue-pdf','gallery'];const which=process.argv[3];if(!which){for(const id of cases){const r=spawnSync(process.execPath,[process.argv[1],exe,id],{stdio:'inherit'});if(r.status!==0)process.exit(r.status||1);}process.exit(0);}assert(cases.includes(which));
const temp = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'huekit-smoke-'));
const profile = path.join(temp,'webview');
const started=performance.now(); const child = spawn(exe, [], {windowsHide:true,env:{...process.env, WEBVIEW2_USER_DATA_FOLDER:profile,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-address=127.0.0.1 --remote-debugging-port=0'},stdio:'ignore'});
let error, browser;
child.on('error', e=>error=e);
async function until(fn, desc, timeout=30000) {const end=Date.now()+timeout; while(Date.now()<end){if(error)throw error;if(child.exitCode!==null)throw Error('Application exited: '+child.exitCode);const value=await fn();if(value)return value;await sleep(200);}throw Error(desc);}
try {
 const socket = await until(async()=>{for(const root of [profile,path.join(profile,'EBWebView')]){
 const raw=await fs.readFile(path.join(root,'DevToolsActivePort'),'utf8').catch(()=>null);
 const m=raw?.trim().match(/^(\d+)\r?\n(\/devtools\/browser\/[a-z\d-]+)$/i);
 if(m && +m[1]>0 && +m[1]<65536)return 'ws://127.0.0.1:'+m[1]+m[2];
 }},'No test-profile WebView2 debug endpoint. Native smoke unverified; do not attach to an existing browser.');
 browser=await chromium.connectOverCDP(socket,{timeout:15000});
 const isApp=url=>/^https?:\/\/tauri\.localhost(?:\/|$)/i.test(url);
 const page=await until(()=>browser.contexts().flatMap(c=>c.pages()).find(p=>isApp(p.url())), 'Packaged local Tauri page did not load.');
 page.on('pageerror',e=>console.error('Page error:',e.message));page.on('console',m=>{if(m.type()==='error')console.warn('Console:',m.text())});const ctx=page.context(), home=page.url(), origin=new URL(home).origin;
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());return /^https?:$/.test(u.protocol)&&u.origin!==origin?r.abort():r.continue();});
 console.log('Startup to workspace readiness (ms):',Math.round(performance.now()-started));
 await page.locator('.hk-launcher').waitFor({state:'attached'});if(which==='pdf-editor'&&process.env.HUEKIT_SMOKE_SCREENSHOTS==='1')await page.screenshot({path:'.check-desktop-verify/dashboard.png'});await page.locator('body').click({position:{x:1,y:1}});await page.keyboard.press('Control+k');const dialog=page.getByRole('dialog',{name:'Switch tools'});await dialog.getByRole('searchbox').fill('scanner');await dialog.getByRole('link',{name:'Document Scanner'}).click();await page.locator('#pick:enabled').waitFor();console.log('PASS native Ctrl+K > search > scanner');await page.goto(home);
 const tools=['hue-pdf','pdf-editor','document-scanner','reduce-pdf-size','merge-pdf-images','pdf-converter'];
 for(const tool of tools){
  const tick=performance.now();await page.goto(home);
  const a=page.locator('a[href*="/'+tool+'/"]').first();
  await a.waitFor({state:'attached'}); const target=new URL(await a.getAttribute('href'),home);assert.equal(target.origin,origin);
  await page.goto(target.href);await page.locator('input[type=file]').first().waitFor({state:'attached'});assert(page.url().includes('/'+tool+'/'));console.log('PASS local tool:',tool,Math.round(performance.now()-tick)+'ms incl. home');
 }
 await page.goto(new URL('/tools/document-scanner/',origin).href);
 await page.waitForFunction(()=>document.querySelector('#pick')?.disabled===false);
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=640;c.height=480;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.fillStyle='black';g.font='32px sans-serif';g.fillText('Synthetic HueKit fixture',40,100);return c.toDataURL('image/png').split(',')[1];});
 const cdp=await ctx.newCDPSession(page);const dest=path.join(temp,'downloads');await fs.mkdir(dest);if(which==='document-scanner'){await page.locator('#files').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await page.locator('#finish').click();await page.locator('#save').waitFor();
 await cdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:dest});
 await page.locator('#save').click();
 const pdf=await until(async()=>{const name=(await fs.readdir(dest)).find(n=>/\.pdf$/i.test(n));if(!name)return; const data=await fs.readFile(path.join(dest,name));return PDFDocument.load(data).catch(()=>null);},'No valid exported PDF in isolated download directory.');
 assert.equal(pdf.getPageCount(),1);console.log('PASS native scanner image import and one-page PDF download. Physical camera not tested.');}
 const observed=[],blocked=[];
 ctx.on('request',req=>{if(/^https?:/.test(req.url()))observed.push(new URL(req.url()).origin);});
 await ctx.unroute('**/*');await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(/^https?:$/.test(u.protocol)&&u.origin!==origin){blocked.push(u.origin);return r.abort();}return r.continue();});
 async function exported(action,ext,timeout=10000){const slot=dest;for(const n of await fs.readdir(slot))await fs.unlink(path.join(slot,n));const session=await ctx.newCDPSession(page);await session.send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:slot});await action();console.log("requested download",page.url());return until(async()=>{const name=(await fs.readdir(slot)).find(n=>n.toLowerCase().endsWith(ext));if(!name)return;return fs.readFile(path.join(slot,name));},'No '+ext+' downloaded',timeout).catch(async e=>{console.error('Export status:',await page.locator('#status,#message,#export-state').allTextContents().catch(()=>[]));throw e;});}
 if(which==='gallery'){const {gallery}=await import('./gallery-smoke.mjs');await gallery({page,origin,cdp,exported});}
 const image={name:'page.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
 if(which==='document-scanner'){await page.locator('#ocr-enable').check();page.on('requestfailed',r=>console.warn('Failed local request:',r.url().slice(0,160),r.failure()?.errorText));
 const ocr=await Promise.race([exported(()=>page.locator('#save').click(),'.pdf',90000),page.waitForFunction(()=>/failed|could not/i.test(document.querySelector('#export-state')?.textContent||''),null,{timeout:92000}).then(async()=>{throw Error('Scanner: '+await page.locator('#export-state').innerText());})]);
 const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');const doc=await getDocument({data:new Uint8Array(ocr),useSystemFonts:true}).promise;
 try{const words=(await (await doc.getPage(1)).getTextContent()).items.map(x=>x.str).join(' ');assert.match(words,/synthetic/i);}finally{await doc.cleanup();}
 console.log('PASS scanner local OCR output contains selectable fixture text');}
 const testPdf=await PDFDocument.create();testPdf.addPage([600,800]).drawText('Synthetic word 2764',{x:45,y:700,size:26});
 testPdf.getPage(0).drawRectangle({x:10,y:15,width:120,height:60,color:rgb(0,0,0)});const file={name:'sample.pdf',mimeType:'application/pdf',buffer:Buffer.from(await testPdf.save())};
 async function open(id,sel){console.log("testing:",id);await page.goto(new URL('/tools/'+id+'/index.html',origin).href);await page.locator(sel).waitFor({state:'attached'});}
 if(which==='pdf-editor'){await open('pdf-editor','#file:enabled');await page.locator('#file').setInputFiles(file);await page.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Ready.'));if(process.env.HUEKIT_SMOKE_SCREENSHOTS==='1')await page.screenshot({path:'.check-desktop-verify/editor.png'});await page.locator('#text').click();await page.locator('#marks').click({position:{x:50,y:80}});await page.locator('#inline-text').fill('Edited in desktop');await page.keyboard.press('Enter');
 assert.equal((await PDFDocument.load(await exported(()=>page.locator('#export').click(),'.pdf'))).getPageCount(),1);console.log('PASS PDF Editor placed text and exported');}
 if(which==='merge-pdf-images'){await open('merge-pdf-images','#files');await page.locator('#files').setInputFiles([file,image]);assert.equal((await PDFDocument.load(await exported(()=>page.locator('#merge').click(),'.pdf'))).getPageCount(),2);console.log('PASS PDF + image merged into two-page PDF');}
 if(which==='pdf-converter'){await open('pdf-converter','#file:enabled');await page.locator('#file').setInputFiles(file);await page.locator('[name=fmt][value=txt]').check();await page.locator('#run').click();assert.match((await exported(()=>page.locator('#download').click(),'.txt')).toString(),/Synthetic word 2764/);console.log('PASS text conversion actual file');}
 if(which==='reduce-pdf-size'){const jpeg=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=1800;c.height=2000;const g=c.getContext('2d');const im=g.createImageData(c.width,c.height);let seed=1;for(let i=0;i<im.data.length;i+=4){seed=(1664525*seed+1013904223)>>>0;im.data[i]=seed&255;im.data[i+1]=seed>>>12&255;im.data[i+2]=seed>>>24;im.data[i+3]=255;}g.putImageData(im,0,0);return c.toDataURL('image/jpeg',.98).split(',')[1];});
 const big=await PDFDocument.create();big.addPage([600,800]).drawImage(await big.embedJpg(Buffer.from(jpeg,'base64')),{x:0,y:0,width:600,height:800});const bytes=Buffer.from(await big.save());
 await open('reduce-pdf-size','#file:enabled');await page.locator('#file').setInputFiles({...file,buffer:bytes});await page.getByRole('button',{name:'Reduce file size'}).click();const reduced=await exported(()=>page.getByRole('link',{name:'Download smaller PDF'}).click(),'.pdf');assert(reduced.length<bytes.length);assert.equal((await PDFDocument.load(reduced)).getPageCount(),1);console.log('PASS valid smaller PDF:',bytes.length,'to',reduced.length);}
 if(which==='hue-pdf'){await open('hue-pdf','#sample');await page.locator('#sample').click();await page.locator('.textLayer span').filter({hasText:'Color study'}).first().waitFor();
 assert.equal((await PDFDocument.load(await exported(()=>page.locator('#download').click(),'.pdf'))).getPageCount()>=1,true);console.log('PASS Hue PDF import and recolor export');}
 assert.deepEqual(blocked,[]);assert(observed.every(o=>o===origin),JSON.stringify([...new Set(observed)]));console.log('PASS observed HTTP(S) document-processing requests stayed at local packaged origin');

} finally {
 if(browser) await browser.close().catch(()=>{});
 if(child.pid && child.exitCode===null)child.kill();
 if(path.dirname(temp)===await fs.realpath(os.tmpdir()) && path.basename(temp).startsWith('huekit-smoke-'))await fs.rm(temp,{recursive:true,force:true,maxRetries:10,retryDelay:300}).catch(()=>console.warn('Temporary smoke profile still in use:',temp));
}
