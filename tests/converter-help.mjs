import assert from 'node:assert/strict'
import {chromium,webkit} from 'playwright'
import {preview} from 'vite'
import {PDFDocument} from 'pdf-lib'
import {readFile,mkdir} from 'node:fs/promises'
import path from 'node:path'
const [mode='desktop']=process.argv.slice(2)
const server=await preview({configFile:mode==='desktop'?'desktop/vite.config.js':'vite.config.js',preview:{port:0,host:'127.0.0.1'}})
const home='http://127.0.0.1:'+server.httpServer.address().port+'/'
const pdf=await PDFDocument.create();pdf.addPage().drawText('Synthetic Help placement PDF')
const file={name:'Help sample.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())}
try{
 for(const [name,engine,options] of [['edge',chromium,{channel:'msedge'}],['webkit',webkit,{}]]){
  const browser=await engine.launch(options)
  try {
   for(const width of [1280,390,320]) for(const dark of [false,true]){
    const page=await browser.newPage({viewport:{width,height:820}})
    await page.addInitScript(v=>localStorage.setItem('theme',v?'dark':'light'),dark)
    await page.goto(home+(mode==='desktop'?'#/tools/pdf-converter':'tools/pdf-converter/'))
    const pane=mode==='desktop'?page.frameLocator('#hk-tool-frame'):page
    await pane.locator('#file').waitFor({state:'attached'})
    const chrome=mode==='desktop'?page:pane
    const trigger=mode==='desktop'?'#hk-converter-help':'#help-toggle',panel=mode==='desktop'?'#hk-converter-help-panel':'#help-panel',dismiss=mode==='desktop'?'.hk-help-close':'.pop-close'
    await chrome.locator(trigger).waitFor()
    const help=async(state)=>{
     assert.equal(await pane.locator('body').getAttribute('data-state'),state)
     await chrome.locator(trigger).click()
     assert.ok(await chrome.locator(panel).isVisible())
     const result=await chrome.locator(panel).evaluate(e=>{
      const r=e.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1
     })
     assert.ok(result,'Help panel fits viewport')
     for(const link of await chrome.locator(panel+' a').all()){
      const dl=page.waitForEvent('download');await link.click()
      const data=await readFile(await (await dl).path(),'utf8');assert.match(data,/licen[sc]e|copyright/i)
     }
     await chrome.locator(panel+' '+dismiss).click()
     assert.ok(await pane.locator('html').evaluate(e=>e.scrollWidth<=innerWidth+1))
     assert.equal(await pane.locator('body>header').isVisible(),mode!=='desktop')
     if(mode==='desktop'){
      assert.equal(await pane.locator('#help-toggle').isVisible(),false)
      assert.equal(await page.locator('.hk-top .hk-switch-tools + #hk-converter-help').count(),1)
      assert.ok(await page.locator(trigger).evaluate(el=>{const a=el.getBoundingClientRect(),b=document.querySelector('.hk-top').getBoundingClientRect(),s=el.previousElementSibling.getBoundingClientRect();return a.top>=b.top-1&&a.bottom<=b.bottom+1&&a.left>=s.right&&a.right<=b.right+1&&Math.abs((a.top+a.bottom)-(s.top+s.bottom))<=2}))
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
     }
    }
    await help('empty')
    await pane.locator('#file').setInputFiles(file)
    await pane.locator('#original-paper canvas').waitFor()
    // The settings summary is only inside its menu; toolbar controls stay on one baseline.
    assert.equal(await pane.locator('#settings-summary').isVisible(),false)
    assert.equal(await pane.locator('.workbar #settings-summary').count(),0)
    const geometry=await pane.locator('#settings-toggle').evaluate(el=>{const a=el.getBoundingClientRect(),b=document.querySelector('#format-toggle').getBoundingClientRect(),c=document.querySelector('#run').getBoundingClientRect();return [Math.abs(a.height-b.height),Math.abs((a.top+a.bottom)-(b.top+b.bottom)),Math.abs((a.top+a.bottom)-(c.top+c.bottom))]})
    assert.ok(geometry.every(x=>x<=2),'Options should align with neighboring toolbar buttons: '+geometry)
    await pane.locator('#settings-toggle').click()
    assert.ok(await pane.locator('#settings-summary').isVisible())
    await pane.locator('#settings-panel .pop-close').click()
    await help('loaded')
    if(process.env.HELP_ARTIFACTS&&name==='edge'){
     await mkdir(process.env.HELP_ARTIFACTS,{recursive:true})
     await page.screenshot({path:path.join(process.env.HELP_ARTIFACTS,mode+'-'+width+'-'+dark+'.png')})
    }
    await pane.locator('#run').click();await pane.locator('#preview-download').waitFor();await help('result')
    await pane.locator('#files-toggle').click();await pane.getByRole('button',{name:'Remove Help sample.pdf'}).click();await help('empty')
    await page.close()
    console.log(mode,name,width,dark?'dark':'light','Help placement and notices OK')
   }
  }finally{await browser.close()}
 }
}finally{server.httpServer.close()}
