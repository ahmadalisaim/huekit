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
    await pane.locator('#help-toggle').waitFor()
    const help=async(state)=>{
     assert.equal(await pane.locator('body').getAttribute('data-state'),state)
     await pane.locator('#help-toggle').click()
     assert.ok(await pane.locator('#help-panel').isVisible())
     const result=await pane.locator('#help-panel').evaluate(e=>{
      const r=e.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1
     })
     assert.ok(result,'Help panel fits viewport')
     for(const link of await pane.locator('#help-panel a').all()){
      const dl=page.waitForEvent('download');await link.click()
      const data=await readFile(await (await dl).path(),'utf8');assert.match(data,/licen[sc]e|copyright/i)
     }
     await pane.locator('#help-panel .pop-close').click()
     assert.ok(await pane.locator('html').evaluate(e=>e.scrollWidth<=innerWidth+1))
     assert.equal(await pane.locator('body>header').isVisible(),mode!=='desktop')
     if(mode==='desktop'){
      const selector=state==='empty'?'#drop-zone>#help':'.file-title>#help'
      assert.equal(await pane.locator(selector).count(),1)
      if(state!=='empty')assert.ok(await pane.locator('#help').evaluate(el=>{const a=el.getBoundingClientRect(),b=document.querySelector('.file-title').getBoundingClientRect();return a.top>=b.top-1&&a.bottom<=b.bottom+1}))
     }
    }
    await help('empty')
    await pane.locator('#file').setInputFiles(file)
    await pane.locator('#original-paper canvas').waitFor()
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
