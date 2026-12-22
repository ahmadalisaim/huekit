// Run with the Vite dev server listening on port 5173.
import {chromium} from 'playwright'
import {PDFDocument, decodePDFRawStream, PDFName} from 'pdf-lib'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try {
 const p=await browser.newPage()
 p.setDefaultTimeout(7500)
 p.on('pageerror',console.error)
 await p.goto(process.argv[2]||'http://127.0.0.1:5173/tools/hue-pdf/')
 await p.click('#sample')
 const title=p.locator('.textLayer span').filter({hasText:'Color study'})
 await title.waitFor()
 const text=()=>p.locator('.textLayer').textContent()
 const before=await text()
 await p.waitForFunction(()=>{
   const c=document.querySelector('canvas')
   return c.getContext('2d').getImageData(c.width*.21,c.height*.48,1,1).data[0]===112
 })
 const [file]=await Promise.all([p.waitForEvent('download'),p.click('#download')])
 const doc=await PDFDocument.load(await readFile(await file.path()))
 for(const page of doc.getPages()){
   const stream=Buffer.from(decodePDFRawStream(page.node.Contents()).decode()).toString('latin1')
   assert.match(stream,/ Tj/)
   assert.match(stream,/ c\b/)
   assert.match(stream,/0\.4392157 0\.2784314 0\.9215686 rg/)
   assert.equal(page.node.Resources().lookup(PDFName.of('XObject'))?.keys().length||0,0)
 }
 await p.click('#close')
 await p.setInputFiles('#file',await file.path())
 await title.waitFor()
 assert.equal(await text(),before)
 const box=await title.boundingBox()
 console.log('Title bounds',box,'Canvas',await p.locator('#preview').boundingBox())
 await p.mouse.move(box.x+1,box.y+box.height/2)
 await p.mouse.down()
 await p.mouse.move(box.x+box.width-1,box.y+box.height/2,{steps:10})
 await p.mouse.up()
 assert.equal(await p.evaluate(()=>getSelection().toString()),'Color study')
 console.log('Text selection, extraction, native vectors and recoloring passed')
 await p.click('#close')
 await p.click('#sample')
 await title.waitFor()
 await p.check('#textOnly')
 const checkTextOnly=()=>p.waitForFunction(()=>{
   const canvas=document.querySelector('#preview'), ctx=canvas.getContext('2d')
   const shape=ctx.getImageData(canvas.width*.21,canvas.height*.48,1,1).data
   const title=ctx.getImageData(45,150,650,135).data
   return shape[0]===0 && title.some((v,i)=>i%4===0&&v===112&&title[i+2]===235)
 })
 await checkTextOnly()
 const [textFile]=await Promise.all([p.waitForEvent('download'),p.click('#download')])
 await p.click('#close')
 await p.setInputFiles('#file',await textFile.path())
 await title.waitFor()
 await p.click('#original')
 await checkTextOnly()
 assert.equal(await text(),before)
 console.log('Text-only preview and download passed')
}finally{await browser.close()}
