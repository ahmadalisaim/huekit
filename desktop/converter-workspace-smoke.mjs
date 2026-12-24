import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';import {unzipSync,strFromU8} from 'fflate';
export async function nativeConverter({pane,page,exported,dest,theme}){
 const pic=await pane.evaluate(()=>{const c=document.createElement('canvas');c.width=1000;c.height=560;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,c.width,c.height);x.fillStyle='black';x.font='bold 54px Arial';x.fillText('SCAN TEST INVOICE',70,110);x.font='44px Arial';x.fillText('Reference ALPHA 4821',70,210);x.fillText('Total amount 765',70,300);return c.toDataURL('image/png').split(',')[1]})

 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),a=pdf.addPage([612,792])
 a.drawText('Native text and table',{font,size:22,x:42,y:700})
 for(let r=0;r<2;r++)for(let c=0;c<3;c++){const x=[42,110,220,340],y=590-r*26;a.drawRectangle({x:x[c],y,width:x[c+1]-x[c],height:26,borderWidth:.5,borderColor:rgb(.1,.1,.1)});a.drawText([['Ref','Product','Quantity'],['0001','Example','21']][r][c],{font,size:10,x:x[c]+5,y:y+9})}
 const b=pdf.addPage([612,792]);b.drawImage(await pdf.embedPng(Buffer.from(pic,'base64')),{x:40,y:350,width:532,height:298})
 const c=pdf.addPage([612,792]);c.drawRectangle({x:100,y:100,width:300,height:400,color:rgb(.2,.3,.8)})
 const file={name:'mixed-synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())}

 pane.setDefaultTimeout?.(90000);
 assert(await pane.locator('#start').isVisible());assert(!await pane.locator('#workspace').isVisible());
 const cdp=await page.context().newCDPSession(page);
 const help=async(state)=>{
  assert.equal(await pane.locator('body').getAttribute('data-state'),state);
  const trigger=page.locator('.hk-top .hk-switch-tools + #hk-converter-help'),panel=page.locator('#hk-converter-help-panel');
  assert.equal(await trigger.count(),1);assert(!await pane.locator('body>header').isVisible());assert(!await pane.locator('#help-toggle').isVisible());
  assert(await trigger.evaluate(el=>{const a=el.getBoundingClientRect(),b=document.querySelector('.hk-top').getBoundingClientRect(),s=el.previousElementSibling.getBoundingClientRect();return a.top>=b.top-1&&a.bottom<=b.bottom+1&&a.left>=s.right&&a.right<=b.right+1&&Math.abs((a.top+a.bottom)-(s.top+s.bottom))<=2}));
  await trigger.click();assert(await panel.isVisible());assert(await panel.evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1}));
  for(const link of await panel.locator('a').all()){assert(await link.isVisible());assert(await page.evaluate(async url=>{const r=await fetch(url);return r.ok && /licen[sc]e|copyright/i.test(await r.text())},await link.getAttribute('href')))}
  await panel.locator('.hk-help-close').click();
  assert(await pane.locator('html').evaluate(e=>e.scrollWidth<=innerWidth+1));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(state==='loaded'){
   assert(!await pane.locator('#settings-summary').isVisible());
   assert.equal(await pane.locator('.workbar #settings-summary').count(),0);
   const geometry=await pane.locator('#settings-toggle').evaluate(el=>{const a=el.getBoundingClientRect(),b=document.querySelector('#format-toggle').getBoundingClientRect(),c=document.querySelector('#run').getBoundingClientRect();return [Math.abs(a.height-b.height),Math.abs((a.top+a.bottom)-(b.top+b.bottom)),Math.abs((a.top+a.bottom)-(c.top+c.bottom))]});
   assert(geometry.every(x=>x<=2),'Options toolbar alignment '+geometry);
   await pane.locator('#settings-toggle').click();assert(await pane.locator('#settings-summary').isVisible());await pane.locator('#settings-panel .pop-close').click();
  }
 };
 const helpMatrix=async(state)=>{for(const want of [true,false]){
  if((await theme.getAttribute('aria-pressed'))!==String(want))await theme.click();await pane.waitForFunction(v=>document.documentElement.classList.contains('dark')===v,want);
  await help(state);
  await page.getByRole('button',{name:'Collapse sidebar',exact:true}).click();await help(state);
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:650,height:780,deviceScaleFactor:1,mobile:false});await pane.waitForFunction(()=>innerWidth<=820);await help(state);
  await cdp.send('Emulation.clearDeviceMetricsOverride');await page.getByRole('button',{name:'Expand sidebar',exact:true}).click();
 }};
 await helpMatrix('empty');
 await pane.locator('#file').setInputFiles(file);
 await pane.locator('#original-paper canvas').waitFor();await helpMatrix('loaded');

 const run=pane.locator('#run');const settings=async()=>{if(!(await pane.locator('#settings-panel').isVisible()))await pane.locator('#settings-toggle').click()};
 const close=async()=>{const btn=pane.locator('.pop-panel:popover-open .pop-close');if(await btn.count())await btn.click()};
 await settings();const download=()=>exported(()=>pane.locator('#preview-download').click(),'.docx',30000);
 const convert=async()=>{const prior=(await fs.readdir(dest)).sort();await close();await run.click();await pane.waitForFunction(()=>!document.querySelector('#run').disabled,null,{timeout:120000});assert.deepEqual((await fs.readdir(dest)).sort(),prior);assert.equal(await pane.locator('body[data-state=result]').isVisible(),true,await pane.locator('#status').textContent())};
  await pane.locator('#range').fill('1, 3');await convert()
  let out=unzipSync(await download());let xml=strFromU8(out['word/document.xml'])
  assert.match(xml,/Native text and table/);assert.match(xml,/<w:tbl>/);assert.equal((xml.match(/<w:sectPr>/g)||[]).length,2);assert.equal(Object.keys(out).filter(k=>k.startsWith('word/media/')).length,1)
  assert.match(await pane.locator('#files .file-note').textContent(),/kept as pictures/)
  assert.equal(await pane.locator('#comparison').getAttribute('data-mode'),'original');assert.match(await pane.locator('#source-page').textContent(),/1 \/ 3/);await pane.locator('#original-paper canvas').waitFor();await pane.locator('[data-preview=converted]').click();await pane.locator('#converted-paper .word-grid').waitFor()
  if(await pane.locator('[data-preview=compare]').isVisible()){await pane.locator('[data-preview=compare]').click();await pane.locator('#original-paper canvas').waitFor();await pane.locator('#converted-paper .word-grid').waitFor();await pane.locator('[data-preview=converted]').click()}
  assert.equal(await pane.locator('#converted-paper .word-grid').isVisible(),true)
  await pane.locator('#next-page').click();assert.match(await pane.locator('#converted-paper').textContent(),/not included/)
  await pane.locator('#next-page').click();await pane.locator('#converted-paper img').waitFor({state:'visible'})
  await pane.locator('#prev-page').click();await pane.locator('#prev-page').click()
  await settings();await pane.locator('#range').fill('2');assert.equal(await pane.locator('body[data-state=result]').isVisible(),false);assert.equal(await pane.locator('#preview-download').isVisible(),false)
  await pane.locator('#ocr').check();await convert()
  out=unzipSync(await download());xml=strFromU8(out['word/document.xml'])
  assert.match(xml,/SCAN/);assert.match(xml,/4821/);assert.match(await pane.locator('#files .file-note').textContent(),/recognized using English OCR/)
  assert.equal(await pane.locator('#comparison').getAttribute('data-mode'),'original');assert.match(await pane.locator('#source-page').textContent(),/1 \/ 3/);await pane.locator('[data-preview=converted]').click();await pane.waitForFunction(()=>document.querySelector('#source-page').textContent==='Source page 2 / 3',null,{timeout:5000});assert.match(await pane.locator('#source-page').textContent(),/2 \/ 3/);assert.match(await pane.locator('#converted-paper').textContent(),/4821/)
  if(await pane.locator('[data-preview=original]').isVisible()){assert.equal(await pane.locator('.original-side').isVisible(),false);await pane.locator('[data-preview=original]').click();await pane.locator('#original-paper canvas').waitFor();assert.match(await pane.locator('#source-page').textContent(),/2 \/ 3/)}

 const artifacts=process.env.CONVERTER_NATIVE_ARTIFACTS;
 if(artifacts){await fs.mkdir(artifacts,{recursive:true});for(const want of [true,false]){if((await theme.getAttribute('aria-pressed'))!==String(want))await theme.click();await pane.waitForFunction(v=>document.documentElement.classList.contains('dark')===v,want);await pane.evaluate(()=>{window.scrollTo(0,0);document.querySelector('#comparison').scrollIntoView({block:'start'});});await page.screenshot({path:path.join(artifacts,want?'dark.png':'light.png')});}}
 await settings();await pane.locator('#range').fill('4');await close();await run.click();await pane.waitForFunction(()=>!document.querySelector('#run').disabled);assert.equal(await pane.locator('body[data-state=result]').isVisible(),false);assert.match(await pane.locator('#status').textContent(),/Page range/);
 const five=await PDFDocument.create();for(let i=1;i<=5;i++)five.addPage().drawText('Marker PAGE '+i);await pane.locator('#file').setInputFiles({name:'five-pages.pdf',mimeType:'application/pdf',buffer:Buffer.from(await five.save())});await settings();await pane.locator('#range').fill('3-5');await close();await run.click();await pane.waitForFunction(()=>!document.querySelector('#run').disabled);await pane.locator('#files-toggle').click();await pane.locator('#queue-panel').waitFor();assert.match(await pane.locator('#files .file-note').textContent(),/range/i);await pane.locator('#files .result-view').click();const ranged=strFromU8(unzipSync(await download())['word/document.xml']);for(const n of [3,4,5])assert(ranged.includes('Marker PAGE '+n));assert(!ranged.includes('Marker PAGE 2'));
 await cdp.send('Emulation.setDeviceMetricsOverride',{width:650,height:780,deviceScaleFactor:1,mobile:false});await pane.waitForFunction(()=>innerWidth<=820);await pane.locator('[data-preview=original]').click();await pane.locator('#original-paper canvas').waitFor();assert(!await pane.locator('[data-preview=compare]').isVisible());await pane.locator('[data-preview=converted]').click();assert(await pane.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));await cdp.send('Emulation.clearDeviceMetricsOverride');await cdp.detach();
 console.log('PASS packaged comparison workspace: actual mixed Word download, synchronized page selection, range and local OCR, invalidation/remediation, both themes, manual download.');
}
