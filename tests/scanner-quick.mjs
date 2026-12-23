import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {PDFDocument} from 'pdf-lib'
const home=new URL(process.argv[2]||'http://127.0.0.1:5202/')
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{for(const [width,height] of [[320,480],[700,320],[1280,800]]){
 const p=await browser.newPage({viewport:{width,height},hasTouch:width<1000}),errors=[],external=[]
 try{
 p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==home.origin||r.method()!=='GET'))external.push(r.url())})
 await p.addInitScript(()=>{window.mockStreams=[];navigator.mediaDevices.getUserMedia=async()=>{const c=document.createElement('canvas');c.width=640;c.height=480;const g=c.getContext('2d');const s=c.captureStream(10);window.mockStreams.push(s)
   window.paint=kind=>{g.fillStyle=kind==='dark'?'#080808':kind==='flat'?'#bbbbbb':'#343239';g.fillRect(0,0,c.width,c.height)
    if(kind==='paper'){g.beginPath();[[105,65],[541,76],[553,426],[74,402]].forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.closePath();g.fillStyle='#f8f6e8';g.fill();g.fillStyle='#23212b';g.font='20px sans-serif';for(let i=0;i<8;i++)g.fillText('Synthetic service page '+i,136,135+i*31)}
    s.getVideoTracks()[0].requestFrame?.()};window.paint('paper');return s}})
 await p.goto(new URL('tools/document-scanner/',home).href);await p.waitForFunction(()=>typeof document.querySelector('#files').onchange==='function');assert.equal(await p.evaluate(()=>window.mockStreams.length),0)
 await p.locator('#camera').click();await p.waitForFunction(()=>!document.querySelector('#capture').disabled);assert.equal(await p.locator('#quick').isChecked(),true);const shutter=await p.locator('#capture').boundingBox();assert.ok(Math.abs(shutter.x+shutter.width/2-width/2)<2,'Shutter centered with Quick scan control')
 await p.waitForFunction(()=>document.querySelector('#live-poly').hasAttribute('points'));assert.equal(await p.locator('#live-outline').getAttribute('viewBox'),'0 0 640 480')
 for(let n=1;n<=3;n++){if(n===2){await p.evaluate(()=>window.paint('dark'));await p.locator('#live-hint').filter({hasText:'Low light'}).waitFor();await p.waitForFunction(()=>!document.querySelector('#live-poly').hasAttribute('points'))}
  if(n===3){await p.evaluate(()=>window.paint('flat'));await p.locator('#live-hint').filter({hasText:'blur'}).waitFor()}
  await p.locator('#capture').click();await p.waitForFunction(n=>document.querySelector('#camera-page').textContent.includes(n+' saved')&&!document.querySelector('#capture').disabled,n)
  assert.ok(await p.locator('#live').isVisible());assert.equal(await p.evaluate(()=>window.mockStreams.length),1);assert.equal(await p.evaluate(()=>window.mockStreams[0].getVideoTracks()[0].readyState),'live')
 }
 await p.getByRole('button',{name:'Done',exact:true}).click();assert.ok(!(await p.locator('#live').isVisible()));assert.equal(await p.locator('#count').textContent(),'3 pages');assert.equal(await p.evaluate(()=>window.mockStreams[0].getVideoTracks()[0].readyState),'ended')
 await p.locator('#retake').click();await p.waitForFunction(()=>!document.querySelector('#capture').disabled);assert.ok(!(await p.locator('#quick-option').isVisible()));await p.locator('#stop').click();assert.equal(await p.locator('#count').textContent(),'3 pages')
 await p.getByRole('button',{name:'Refine edges',exact:true}).click();await p.locator('#auto-work').uncheck();await p.getByRole('button',{name:'Apply edges'}).click();;await p.locator('#next-scan').click();await p.waitForFunction(()=>!document.querySelector('#capture').disabled);await p.evaluate(()=>window.paint('dark'));await p.locator('#live-hint').filter({hasText:'Low light'}).waitFor();await p.evaluate(()=>window.paint('paper'));await p.waitForFunction(()=>document.querySelector('#live-hint').hidden);assert.ok(!(await p.locator('#live-poly').getAttribute('points')));await p.locator('#stop').click()
 const exportButton=p.getByRole('button',{name:'Download PDF'});await p.locator('#quality').selectOption('medium');await p.waitForFunction(()=>Number(document.querySelector('#size-estimate').dataset.bytes)>0);const estimate=Number(await p.locator('#size-estimate').getAttribute('data-bytes'));const next=p.waitForEvent('download');await exportButton.click();const dl=await next,bytes=await readFile(await dl.path()),pdf=await PDFDocument.load(bytes);assert.equal(pdf.getPageCount(),3);assert.ok(Math.abs(estimate-bytes.length)<Math.max(3000,bytes.length*.08),estimate+' vs '+bytes.length);assert.equal(await p.evaluate(()=>window.mockStreams.every(s=>s.getTracks().every(t=>t.readyState==='ended'))),true)
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log(width+'x'+height+' quick scan: one stream, three pages, Done/retake, live outline, dim and soft scene, size estimate '+estimate+' vs '+bytes.length+' bytes passed')
 }finally{await p.close()}
}}finally{await browser.close()}
