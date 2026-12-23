import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {PDFDocument,PDFName} from 'pdf-lib'
const home=new URL(process.argv[2]||'http://127.0.0.1:5196/')
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{for(const width of [1280,390]){
 const page=await browser.newPage({viewport:{width,height:840},hasTouch:width<600})
 try{
 const errors=[],bad=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==home.origin||r.method()!=='GET'))bad.push(r.url())})
 await page.goto(home.href);await page.locator('#tool-search').fill('scanner');await page.getByRole('link',{name:/Document Scanner/}).click()
 await page.waitForFunction(()=>typeof document.querySelector('#files').onchange==='function'&&!document.querySelector('#pick').disabled)
 const fixture=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=2160;c.height=3000;const g=c.getContext('2d');const image=g.createImageData(c.width,c.height);let seed=391
   for(let i=0;i<image.data.length;i+=4){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const paper=232+(seed>>>27)/2;image.data[i]=paper+2;image.data[i+1]=paper;image.data[i+2]=paper-3;image.data[i+3]=255}g.putImageData(image,0,0)
   g.fillStyle='#182038';g.font='bold 54px Arial';g.fillText('Synthetic service summary',80,105);g.font='22px Arial';g.fillText('Fine print: 0123456789 / abcdefghijklmnopqrstuvwxyz',80,185)
   for(let row=0;row<74;row++){const y=263+row*36;if(row%7===0){g.fillStyle='#e2e4ef';g.fillRect(70,y-27,2010,35)}g.fillStyle='#273142';g.font='22px Arial';g.fillText('Section '+(row+1)+'   Example 48931   |   Pump inspection and document verification. Totals and notes must remain readable.',80,y);g.fillText(String((row+17)*13)+'.00',1810,y)}
   return c.toDataURL('image/jpeg',.98).split(',')[1]})
 await page.locator('#files').setInputFiles({name:'synthetic-fine-print.jpg',mimeType:'image/jpeg',buffer:Buffer.from(fixture,'base64')})
 await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('1 page added'))
 const quality=page.getByLabel('Export quality');assert.equal(await quality.inputValue(),'high');assert.deepEqual(await quality.locator('option').allTextContents(),['High quality','Medium quality','Low quality (smallest file)'])
 await page.getByLabel('PDF page size').selectOption(width===1280?'image':'letter');const samples=[]
 for(const [preset,long] of [['high',3000],['medium',2200],['low',1400]]){
   await quality.selectOption(preset);await page.waitForFunction(()=>Number(document.querySelector('#size-estimate').dataset.bytes)>0);const estimate=Number(await page.locator('#size-estimate').getAttribute('data-bytes'));const next=page.waitForEvent('download');await page.getByRole('button',{name:'Download PDF'}).click();const dl=await next,bytes=await readFile(await dl.path()),pdf=await PDFDocument.load(bytes);assert.equal(pdf.getPageCount(),1);assert.ok(Math.abs(bytes.length-estimate)<Math.max(2500,bytes.length*.06),'Estimate close to actual download')
   const p=pdf.getPages()[0],im=pdf.context.lookup(p.node.Resources().lookup(PDFName.of('XObject')).entries()[0][1]);const h=im.dict.get(PDFName.of('Height')).asNumber(),w=im.dict.get(PDFName.of('Width')).asNumber();assert.equal(h,long);assert.equal(w,Math.round(long*2160/3000));assert.equal(im.dict.get(PDFName.of('Filter')).toString(),'/DCTDecode')
   const strokeFraction=await page.evaluate(async jpg=>{const im=new Image();im.src='data:image/jpeg;base64,'+jpg;await im.decode();const c=document.createElement('canvas');c.width=600;c.height=28;const g=c.getContext('2d'),scale=im.width/2160;g.drawImage(im,80*scale,160*scale,600*scale,28*scale,0,0,600,28);const d=g.getImageData(0,0,600,28).data;let dark=0;for(let i=0;i<d.length;i+=4)if(d[i]<135)dark++;return dark/(600*28)},Buffer.from(im.getContents()).toString('base64'));assert.ok(strokeFraction>.04,'Fine-print area has visible dark strokes');samples.push({preset,w,h,bytes:bytes.length,paper:p.getSize(),strokeFraction})
 }
 assert.ok(samples[0].bytes>samples[1].bytes&&samples[1].bytes>samples[2].bytes)
 for(const s of samples)assert.deepEqual(s.paper,width===1280?{width:2160*.36,height:1080}:{width:612,height:792});assert.deepEqual(errors,[]);assert.deepEqual(bad,[]);console.log(width+'px scanner quality comparison '+JSON.stringify(samples))
 }finally{await page.close()}
}}finally{await browser.close()}
