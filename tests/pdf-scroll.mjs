import {inspectText} from './native-text.mjs'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {PDFDocument,degrees} from 'pdf-lib'
const url=new URL('tools/pdf-editor/',process.argv[2]||'http://127.0.0.1:5175/')
const doc=await PDFDocument.create()
for(let i=0;i<48;i++){const p=doc.addPage(i%3?[550,780]:[400,550]);if(i===15)p.setRotation(degrees(90));p.drawText('Section '+i,{x:40,y:450,size:20})}
const bytes=Buffer.from(await doc.save())
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{for(const width of [1280,390,320]){
 const page=await browser.newPage({viewport:{width,height:800},hasTouch:width<600});const errors=[]
 page.on('pageerror',e=>errors.push(String(e)))
 if(width===390)await page.addInitScript(()=>localStorage.setItem('theme','dark'));await page.goto(url.href);await page.waitForFunction(()=>!document.querySelector('#file').disabled)
 await page.setInputFiles('#file',{name:'scroll.pdf',mimeType:'application/pdf',buffer:bytes})
 await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Ready'))
 const current=i=>page.waitForFunction(i=>document.querySelector('.thumb[aria-current="true"]')?.dataset.index===String(i),i)
 const scroll=async i=>{await page.evaluate(i=>{const s=document.querySelector('[data-slot="'+i+'"]'),p=document.querySelector('.scroll');p.scrollTop+=s.getBoundingClientRect().top-p.getBoundingClientRect().top-5},i);await current(i)}
 assert.equal(await page.locator('.page-slot').count(),48)
 if(width===1280){await page.locator('.scroll').hover();await page.mouse.wheel(0,1250);await page.waitForFunction(()=>Number(document.querySelector('.thumb[aria-current=true]').dataset.index)>0)}
 await scroll(21);await scroll(5);await scroll(15)
 assert.ok(await page.locator('.page-slot>canvas').count()<10)
 const visible=await page.evaluate(()=>{const t=document.querySelector('.thumb[aria-current=true]').getBoundingClientRect(),p=document.querySelector(innerWidth<=820?'#thumbs':'#page-panel').getBoundingClientRect();return innerWidth<=820?t.left>=p.left-2&&t.right<=p.right+2:t.top>=p.top-2&&t.bottom<=p.bottom+2});assert.ok(visible)
 await page.locator('#find-query').fill('Section 31');await page.locator('.find-result').first().click();await current(31);await page.locator('.find-hit.active').waitFor()
 await scroll(29);await page.locator('.thumb').nth(3).click();await current(3)
 await page.locator('#text').click();await page.locator('#marks').click({position:{x:45,y:90}});await page.locator('#inline-text').fill('Verified scroll note');await page.locator('#inline-text').press('Enter')
 const download=page.waitForEvent('download');await page.click('#export');const file=await download;const stream=await file.createReadStream(),parts=[];for await(const chunk of stream)parts.push(chunk)
 const output=await PDFDocument.load(Buffer.concat(parts));assert.equal(output.getPageCount(),48);const extracted=await inspectText(Buffer.concat(parts));assert.deepEqual(extracted.map((p,i)=>p.items.some(t=>t.str==='Verified scroll note')?i:-1).filter(i=>i>=0),[3])
 await page.locator('#follow-pages').uncheck();assert.equal(await page.locator('.page-slot').count(),0);await page.locator('#next').click();await current(4);await page.locator('#follow-pages').check();await scroll(2)
 assert.deepEqual(errors,[]);await page.close();console.log(width+'px: 48 pages, scroll both directions, active thumb in view, Find, rotated page, markup export and single-page mode passed')
}}finally{await browser.close()}
