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
const cases=['document-scanner','pdf-editor','merge-pdf-images','pdf-converter','reduce-pdf-size','hue-pdf','gallery','scroll'];const which=process.argv[3];if(!which){for(const id of cases){const r=spawnSync(process.execPath,[process.argv[1],exe,id],{stdio:'inherit'});if(r.status!==0)process.exit(r.status||1);}process.exit(0);}assert(cases.includes(which));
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
 const observed=[],blocked=[];const nativeTheme=url=>{const u=new URL(url);return /^https?:$/.test(u.protocol)&&u.hostname==='ipc.localhost'&&decodeURIComponent(u.pathname)==='/plugin:window|set_theme';};
 ctx.on('request',req=>{if(/^https?:/.test(req.url())&&!nativeTheme(req.url()))observed.push(new URL(req.url()).origin);});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(/^https?:$/.test(u.protocol)&&u.origin!==origin&&!nativeTheme(u.href)){blocked.push(u.origin);return r.abort();}return r.continue();});
 await page.locator('.hk-launcher').waitFor({state:'attached'});
 const stamp=await page.evaluate(()=>{window.__huekitTestRail=document.querySelector('.hk-rail');return window.__huekitTestStamp=crypto.randomUUID();});
 const verifyShell=async()=>assert(await page.evaluate(token=>window.__huekitTestStamp===token&&window.__huekitTestRail===document.querySelector('.hk-rail'),stamp),'Main document or workspace sidebar was replaced');
 let pane;
 async function usePane(id){const frame=await until(()=>page.frames().find(f=>f.parentFrame()===page.mainFrame()&&new URL(f.url()||'about:blank').origin===origin&&new URL(f.url()).pathname==='/tools/'+id+'/index.html'),'Missing pane: '+id);assert(page.url().endsWith('#/tools/'+id));await verifyShell();return frame;}
 async function choose(id){const old=pane;await page.locator('.hk-rail a[href="#/tools/'+id+'"]').click();pane=await usePane(id);if(old&&old!==pane)assert(old.isDetached(),'Old pane was not retired');return pane;}
 console.log('Startup to workspace readiness (ms):',Math.round(performance.now()-started));
 if(which==='pdf-editor'&&process.env.HUEKIT_SMOKE_SCREENSHOTS==='1')await page.screenshot({path:'.check-desktop-verify/dashboard.png'});
 await page.locator('.hk-theme').click();const dark=await page.locator('.hk-theme').getAttribute('aria-pressed');
 await page.keyboard.press('Control+k');const dialog=page.getByRole('dialog',{name:'Switch tools'});await dialog.getByRole('searchbox').fill('scanner');await dialog.getByRole('link',{name:'Document Scanner'}).click();pane=await usePane('document-scanner');await pane.locator('#pick:enabled').waitFor();
 await pane.locator('#pick').focus();await page.keyboard.press('Control+k');await dialog.waitFor();await page.keyboard.press('Escape');
 const tools=['hue-pdf','pdf-editor','document-scanner','reduce-pdf-size','merge-pdf-images','pdf-converter'];
 for(const tool of tools){const tick=performance.now();await choose(tool);await pane.locator('input[type=file]').first().waitFor({state:'attached'});assert.equal(await page.locator('.hk-theme').getAttribute('aria-pressed'),dark);const selector=tool==='hue-pdf'?'body':'html';const marker=await pane.evaluate(()=>window.__huekitThemeMarker=crypto.randomUUID());for(const want of [true,false,true]){const toggle=page.locator('.hk-theme');if((await toggle.getAttribute('aria-pressed'))!==String(want))await toggle.click();await pane.waitForFunction(([sel,value])=>document.querySelector(sel)?.classList.contains('dark')===value,[selector,want],{timeout:6000});assert.equal(await pane.evaluate(()=>window.__huekitThemeMarker),marker,'Theme recreated the child document');await verifyShell();}console.log('PASS local persistent tool + in-pane dark/light:',tool,Math.round(performance.now()-tick)+'ms');}
 await choose('document-scanner');await pane.waitForFunction(()=>document.querySelector('#pick')?.disabled===false);
 const png=await pane.evaluate(()=>{const c=document.createElement('canvas');c.width=640;c.height=480;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.fillStyle='black';g.font='32px sans-serif';g.fillText('Synthetic HueKit fixture',40,100);return c.toDataURL('image/png').split(',')[1];});
 const cdp=await ctx.newCDPSession(page);const dest=path.join(temp,'downloads');await fs.mkdir(dest);if(which==='document-scanner'){await pane.locator('#files').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await pane.locator('#finish').click();await pane.locator('#save').waitFor();
 await cdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:dest});
 await pane.locator('#save').click();
 const pdf=await until(async()=>{const name=(await fs.readdir(dest)).find(n=>/\.pdf$/i.test(n));if(!name)return; const data=await fs.readFile(path.join(dest,name));return PDFDocument.load(data).catch(()=>null);},'No valid exported PDF in isolated download directory.');
 assert.equal(pdf.getPageCount(),1);console.log('PASS native scanner image import and one-page PDF download. Physical camera not tested.');}
 async function exported(action,ext,timeout=10000){const slot=dest;for(const n of await fs.readdir(slot))await fs.unlink(path.join(slot,n));const session=await ctx.newCDPSession(page);await session.send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:slot});await action();console.log("requested download",page.url());return until(async()=>{const name=(await fs.readdir(slot)).find(n=>n.toLowerCase().endsWith(ext));if(!name)return;return fs.readFile(path.join(slot,name));},'No '+ext+' downloaded',timeout).catch(async e=>{console.error('Export status:',await pane.locator('#status,#message,#export-state').allTextContents().catch(()=>[]));throw e;});}
 if(which==='gallery'){const {gallery}=await import('./gallery-smoke.mjs');await gallery({page,origin,cdp,exported,choose,verifyShell});}
 const image={name:'page.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
 if(which==='document-scanner'){await pane.locator('#ocr-enable').check();page.on('requestfailed',r=>console.warn('Failed local request:',r.url().slice(0,160),r.failure()?.errorText));
 const ocr=await Promise.race([exported(()=>pane.locator('#save').click(),'.pdf',90000),pane.waitForFunction(()=>/failed|could not/i.test(document.querySelector('#export-state')?.textContent||''),null,{timeout:92000}).then(async()=>{throw Error('Scanner: '+await pane.locator('#export-state').innerText());})]);
 const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');const doc=await getDocument({data:new Uint8Array(ocr),useSystemFonts:true}).promise;
 try{const words=(await (await doc.getPage(1)).getTextContent()).items.map(x=>x.str).join(' ');assert.match(words,/synthetic/i);}finally{await doc.cleanup();}
 console.log('PASS scanner local OCR output contains selectable fixture text');}
 const testPdf=await PDFDocument.create();testPdf.addPage([600,800]).drawText('Synthetic word 2764',{x:45,y:700,size:26});
 testPdf.getPage(0).drawRectangle({x:10,y:15,width:120,height:60,color:rgb(0,0,0)});const file={name:'sample.pdf',mimeType:'application/pdf',buffer:Buffer.from(await testPdf.save())};
 async function open(id,sel){console.log("testing:",id);await choose(id);await pane.locator(sel).waitFor({state:'attached'});}
if(which==='scroll'){await open('pdf-editor','#file:enabled');
 const fixture=await PDFDocument.create();for(let i=0;i<24;i++){const pg=fixture.addPage(i%2?[510,735]:[600,800]);pg.drawText('Section '+i,{x:40,y:380});}
 await pane.locator('#file').setInputFiles({...file,buffer:Buffer.from(await fixture.save())});await pane.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Ready'));
 const active=i=>pane.waitForFunction(n=>document.querySelector('.thumb[aria-current="true"]')?.dataset.index===String(n)&&document.querySelector('#sheet')?.closest('.page-slot')?.dataset.slot===String(n),i);
 const move=async i=>{await pane.evaluate(n=>{const sc=document.querySelector('.scroll'),slot=document.querySelector('[data-slot="'+n+'"]');sc.scrollTop+=slot.getBoundingClientRect().top-sc.getBoundingClientRect().top-5;},i);await active(i);};
 assert(await pane.locator('#follow-pages').isChecked());assert.equal(await pane.locator('.page-slot').count(),24);
 await pane.locator('.scroll').hover();await page.mouse.wheel(0,1250);await pane.waitForFunction(()=>Number(document.querySelector('.thumb[aria-current=true]').dataset.index)>0);
 async function thumbBadge(index,dark){await active(index);const data=await pane.evaluate(()=>{const t=document.querySelector('.thumb[aria-current=true]'),cap=t.querySelector('.thumb-caption'),b=t.querySelector('.thumb-current');return {index:t.dataset.index,border:getComputedStyle(t).borderTopColor,bg:getComputedStyle(t).backgroundColor,caption:getComputedStyle(cap).backgroundColor,text:b.textContent,visible:[...document.querySelectorAll('.thumb-current')].filter(e=>getComputedStyle(e).display!=='none').length};});assert.equal(data.index,String(index));assert.equal(data.visible,dark?1:0);if(dark){assert.equal(data.text,'Current');assert.equal(data.border,'rgb(196, 168, 255)');assert.equal(data.bg,'rgb(57, 40, 83)');assert.equal(data.caption,'rgb(211, 188, 255)');}else{assert.notEqual(data.border,'rgb(196, 168, 255)');assert.notEqual(data.bg,'rgb(57, 40, 83)');}}
 await pane.locator('.thumb').nth(3).click();await thumbBadge(3,true);await move(2);await thumbBadge(2,true);await page.locator('.hk-theme').click();await pane.waitForFunction(()=>!document.documentElement.classList.contains('dark'));await thumbBadge(2,false);await page.locator('.hk-theme').click();await pane.waitForFunction(()=>document.documentElement.classList.contains('dark'));await thumbBadge(2,true);console.log('PASS native Current badge and lavender palette track clicks and scrolling only in dark mode');await move(0);await move(18);assert(await pane.locator('.page-slot>canvas').count()<10);
 await pane.locator('#find-query').fill('Section 11');await pane.locator('.find-result').first().click();await active(11);
 await pane.locator('#text').click();await pane.locator('#marks').click({position:{x:52,y:81}});await pane.locator('#inline-text').fill('Native scroll marker');await pane.locator('#inline-text').press('Enter');
 const bytes=await exported(()=>pane.locator('#export').click(),'.pdf');const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');const pdf=await getDocument({data:new Uint8Array(bytes),useSystemFonts:true}).promise;try{assert.equal(pdf.numPages,24);const found=[];for(let i=1;i<=24;i++){const p=await pdf.getPage(i);if((await p.getTextContent()).items.some(x=>x.str.includes('Native scroll marker')))found.push(i);}assert.deepEqual(found,[12]);}finally{await pdf.cleanup();}
 await pane.locator('#follow-pages').uncheck();assert.equal(await pane.locator('.page-slot').count(),0);await pane.locator('#follow-pages').check();await move(1);await verifyShell();console.log('PASS native 24-page continuous editor: real wheel, bidirectional scroll, active thumbnail and editable page, virtual canvases, Find, correct-page text export and single-page fallback');}

 if(which==='pdf-editor'){await open('pdf-editor','#file:enabled');await pane.locator('#file').setInputFiles(file);await pane.waitForFunction(()=>document.querySelector('#status')?.textContent.startsWith('Ready.'));if(process.env.HUEKIT_SMOKE_SCREENSHOTS==='1')await page.screenshot({path:'.check-desktop-verify/editor.png'});await pane.locator('#text').click();await pane.locator('#marks').click({position:{x:50,y:80}});await pane.locator('#inline-text').fill('Edited in desktop');await page.keyboard.press('Enter');
 assert.equal((await PDFDocument.load(await exported(()=>pane.locator('#export').click(),'.pdf'))).getPageCount(),1);console.log('PASS PDF Editor placed text and exported');}
 if(which==='merge-pdf-images'){await open('merge-pdf-images','#files');await pane.locator('#files').setInputFiles([file,image]);assert.equal((await PDFDocument.load(await exported(()=>pane.locator('#merge').click(),'.pdf'))).getPageCount(),2);console.log('PASS PDF + image merged into two-page PDF');}
 if(which==='pdf-converter'){await open('pdf-converter','#file:enabled');await pane.locator('#file').setInputFiles(file);await pane.locator('[name=fmt][value=txt]').check();await pane.locator('#run').click();assert.match((await exported(()=>pane.locator('#download').click(),'.txt')).toString(),/Synthetic word 2764/);console.log('PASS text conversion actual file');const jsDialogs=[];page.on('dialog',async d=>{jsDialogs.push(d.type());await d.dismiss();});const original=pane;const link=pane.locator('#download');const blob=await link.getAttribute('href');const nav=page.locator('.hk-rail a[href="#/tools/pdf-editor"]');await nav.click();const guard=page.getByRole('dialog',{name:'Leave PDF Converter?',exact:true});await guard.waitFor();await guard.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(await usePane('pdf-converter'),original);assert.equal(await link.getAttribute('href'),blob);assert.match((await exported(()=>link.click(),'.txt')).toString(),/Synthetic word 2764/);await nav.click();await guard.getByRole('button',{name:'Continue anyway',exact:true}).click();pane=await usePane('pdf-editor');assert(original.isDetached());assert.deepEqual(jsDialogs,[]);await verifyShell();console.log('PASS native navigation guard: cancel retains actual converted output, continue changes only pane; no browser confirmation');}
 if(which==='reduce-pdf-size'){const jpeg=await pane.evaluate(()=>{const c=document.createElement('canvas');c.width=1800;c.height=2000;const g=c.getContext('2d');const im=g.createImageData(c.width,c.height);let seed=1;for(let i=0;i<im.data.length;i+=4){seed=(1664525*seed+1013904223)>>>0;im.data[i]=seed&255;im.data[i+1]=seed>>>12&255;im.data[i+2]=seed>>>24;im.data[i+3]=255;}g.putImageData(im,0,0);return c.toDataURL('image/jpeg',.98).split(',')[1];});
 const big=await PDFDocument.create();big.addPage([600,800]).drawImage(await big.embedJpg(Buffer.from(jpeg,'base64')),{x:0,y:0,width:600,height:800});const bytes=Buffer.from(await big.save());
 await open('reduce-pdf-size','#file:enabled');await pane.locator('#file').setInputFiles({...file,buffer:bytes});await pane.getByRole('button',{name:'Reduce file size'}).click();const reduced=await exported(()=>pane.getByRole('link',{name:'Download smaller PDF'}).click(),'.pdf');assert(reduced.length<bytes.length);assert.equal((await PDFDocument.load(reduced)).getPageCount(),1);console.log('PASS valid smaller PDF:',bytes.length,'to',reduced.length);}
 if(which==='hue-pdf'){await open('hue-pdf','#sample');await pane.locator('#sample').click();await pane.locator('.textLayer span').filter({hasText:'Color study'}).first().waitFor();
 assert.equal((await PDFDocument.load(await exported(()=>pane.locator('#download').click(),'.pdf'))).getPageCount()>=1,true);console.log('PASS Hue PDF import and recolor export');}
 await verifyShell();assert.deepEqual(blocked,[]);assert(observed.every(o=>o===origin),JSON.stringify([...new Set(observed)]));console.log('PASS observed HTTP(S) document-processing requests stayed at local packaged origin');

} finally {
 if(browser) await browser.close().catch(()=>{});
 if(child.pid && child.exitCode===null)child.kill();
 if(path.dirname(temp)===await fs.realpath(os.tmpdir()) && path.basename(temp).startsWith('huekit-smoke-'))await fs.rm(temp,{recursive:true,force:true,maxRetries:10,retryDelay:300}).catch(()=>console.warn('Temporary smoke profile still in use:',temp));
}