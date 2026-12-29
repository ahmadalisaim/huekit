// Called from the isolated Windows smoke harness; it never installs the app or uses a normal profile.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
export async function nativeInvoiceSave({pane,appPid,temp,PDFDocument}){
 const dir=path.join(temp,'exports');await fs.mkdir(dir,{recursive:true});
 const helper=fileURLToPath(new URL('./invoice-save-dialog.test.ps1',import.meta.url));
 async function action(name,mode='save'){
   const dest=path.join(dir,name);
   const child=spawn('powershell.exe',['-NoLogo','-NoProfile','-File',helper,'-AppPid',String(appPid),'-Root',temp,'-Destination',dest,'-Mode',mode],{windowsHide:true,stdio:['ignore','pipe','pipe']});
   let out='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>out+=d);
   const finish=new Promise(resolve=>{child.on('error',e=>resolve(String(e)));child.on('exit',c=>resolve(c===0?'':out||'Dialog helper exited '+c));});
   await pane.locator('#download-pdf').click();const err=await finish;
   if(err)throw Error(err+'; invoice status: '+await pane.locator('#status').innerText());
   await pane.locator('#status').filter({hasText:mode==='save'?'PDF saved.':'Save canceled.'}).waitFor({timeout:10000}).catch(async e=>{throw Error('After '+mode+': '+await pane.locator('#status').innerText()+'; selected fixture bytes='+await fs.stat(dest).then(s=>s.size).catch(()=>0)+'; '+e.message)});
   console.log('PASS native dialog '+mode+': '+name);return dest;
 }
 await pane.locator('#load-sample').click();
 const prior=path.join(dir,'keep-original.pdf');await fs.writeFile(prior,'existing synthetic file');
 await action('keep-original.pdf','cancel');assert.equal(await fs.readFile(prior,'utf8'),'existing synthetic file');
 for(let i=1;i<=3;i++){
   const ref='HUEKIT-QA-'+i;await pane.locator('[name=number]').fill(ref);
   const file=await action('invoice-'+i+'.pdf'), bytes=await fs.readFile(file);assert((await PDFDocument.load(bytes)).getPageCount()>0);
   const task=getDocument({data:new Uint8Array(bytes),useSystemFonts:true});const d=await task.promise;
   try{const pg=await d.getPage(1);const t=(await pg.getTextContent()).items.map(v=>v.str||'').join(' ');assert(t.includes(ref),'Invoice lost '+ref);}finally{await task.destroy();}
 }
 await action('keep-original.pdf','decline');assert.equal(await fs.readFile(prior,'utf8'),'existing synthetic file');
 console.log('PASS three actual native Save As exports with independent PDF text readback, cancellation, declined overwrite, and original preserved.');
}
