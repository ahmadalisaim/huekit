import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import { PDFDocument,rgb } from 'pdf-lib'
import { readFile } from 'node:fs/promises'
const server=await preview({preview:{port:0,host:'127.0.0.1'}})
const home='http://127.0.0.1:'+server.httpServer.address().port+'/'
const tools=['hue-pdf','pdf-editor','document-scanner','reduce-pdf-size','merge-pdf-images','pdf-converter']
const card=['#drop','#landing','#landing','.box','.box','.box']
const pdf=await PDFDocument.create(), sheet=pdf.addPage([180,120])
sheet.drawRectangle({x:0,y:0,width:180,height:120,color:rgb(.9,.2,.1)})
const sample={name:'test.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())}
try{
for(const [name,engine,options] of [['edge',chromium,{channel:'msedge'}],['webkit',webkit,{}]]){
 const browser=await engine.launch(options)
 try{
 for(const width of [1280,390,320]){
  const context=await browser.newContext({viewport:{width,height:800}})
  const p=await context.newPage()
  await p.goto(home);await p.locator('#theme').click()
  for(const [i,t] of tools.entries()){
   await p.goto(home+'tools/'+t+'/');const button=p.locator('#theme');await button.waitFor()
   const isDark=()=>p.evaluate(()=>document.documentElement.classList.contains('dark'))
   assert.ok(await isDark(),t)
   const colors=()=>p.locator(card[i]).first().evaluate(e=>[getComputedStyle(e).backgroundColor,getComputedStyle(e).color])
   const dark=await colors()
   await button.click();assert.equal(await isDark(),false);assert.notDeepEqual(await colors(),dark,t)
   await button.click();assert.ok(await isDark(),t)
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),t+' overflow '+width)
   if(process.env.HUEKIT_THEME_SCREENSHOTS && width===390 && name==='edge')await p.screenshot({path:process.env.TEMP+'/huekit-theme-'+t+'.png'})
   if(t==='pdf-editor'){
    await p.locator('#file').setInputFiles(sample);await p.locator('#sheet canvas').first().waitFor()
    const colors=()=>p.locator('#sheet canvas').first().evaluate(c=>Array.from(c.getContext('2d').getImageData(20,20,1,1).data))
    await p.waitForFunction(()=>{const c=document.querySelector('#sheet canvas');return c&&c.getContext('2d').getImageData(20,20,1,1).data[0]>180})
    const original=await colors();await button.click();assert.deepEqual(await colors(),original);await button.click()
    await p.locator('#sign-tools summary').click();await p.locator('#draw').click();await p.locator('#pad').waitFor()
    assert.equal(await p.locator('#pad').evaluate(e=>getComputedStyle(e).colorScheme),'dark')
    await p.locator('#cancel').click()
   }
   if(t==='merge-pdf-images'){
    await p.locator('#files').setInputFiles(sample);await p.locator('#view-pages').click()
    await p.locator('.page-paper img').first().waitFor()
    const dl=p.waitForEvent('download');await p.locator('#merge').click()
    assert.equal((await PDFDocument.load(await readFile(await (await dl).path()))).getPageCount(),1)
   }
  }
  const other=await context.newPage();await other.goto(home);await other.locator('#theme').click()
  await p.waitForFunction(()=>!document.documentElement.classList.contains('dark'))
  console.log(name,width,'verified all six tools, cross-tab sync, PDF colors, signature dialog and merged export')
  await context.close()
 }
 }finally{await browser.close()}
}
}finally{await server.close()}
