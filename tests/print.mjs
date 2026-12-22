import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{
 const p=await browser.newPage()
 p.setDefaultTimeout(15000)
 // Observe the call without opening a system dialog or sending a print job.
 await p.addInitScript(()=>{
  const proto=HTMLIFrameElement.prototype
  const get=Object.getOwnPropertyDescriptor(proto,'contentWindow').get
  Object.defineProperty(proto,'contentWindow',{get(){
   if(this.title==='PDF for printing')return {print:()=>{window.printed=this.src}}
   return get.call(this)
  }})
 })
 await p.goto(process.argv[2]||'http://127.0.0.1:5173/')
 assert.ok(await p.isDisabled('#print'))
 await p.click('#sample')
 await p.check('#textOnly')
 await p.selectOption('#scope',{index:2})
 assert.ok(await p.isDisabled('#print'))
 await p.fill('#ranges','2-3')
 const [download]=await Promise.all([p.waitForEvent('download'),p.click('#download')])
 const saved=await readFile(await download.path())
 await p.click('#print')
 await p.waitForFunction(()=>window.printed)
 const data=await p.evaluate(async()=>{
  const file=await fetch(window.printed)
  return Array.from(new Uint8Array(await file.arrayBuffer()))
 })
 assert.ok(saved.equals(Buffer.from(data)),'Printed bytes must match downloaded PDF')
 await p.click('#swap')
 assert.ok(await p.isHidden('#printHelp'))
 assert.equal(await p.locator('iframe').count(),0)
 await p.setViewportSize({width:320,height:740})
 await p.evaluate(()=>Object.defineProperty(navigator,'pdfViewerEnabled',{value:false}))
 await p.click('#print')
 await p.waitForSelector('#openPrint')
 assert.match(await p.getAttribute('#openPrint','href'),/^blob:/)
 const box=await p.locator('#print').boundingBox()
 assert.ok(box.x+box.width<=320)
 await p.click('#close')
 assert.ok(await p.isHidden('#printHelp'))
 console.log('Print request, download parity, range validation and mobile fallback passed')
}finally{await browser.close()}
