import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {PDFDocument} from 'pdf-lib'
const browser=await chromium.launch({channel:'msedge'})
try{
 const page=await browser.newPage()
 page.on('dialog',d=>{throw Error('Unexpected native '+d.type())})
 await page.goto(process.argv[2]||'http://127.0.0.1:5296/index.html',{waitUntil:'domcontentloaded'})
 const nav=id=>page.locator('.hk-rail a.hk-nav[href="#/'+(id?'tools/'+id:'')+'"]').click()
 const dialog=page.getByRole('dialog',{name:/^Leave /})
 await nav('pdf-editor')
 const frame=await page.locator('#hk-tool-frame').elementHandle()
 const doc=await PDFDocument.create();doc.addPage([200,200]);const tool=page.frameLocator('#hk-tool-frame');await tool.locator('#file:enabled').setInputFiles({name:'fixture.pdf',mimeType:'application/pdf',buffer:Buffer.from(await doc.save())});await tool.locator('#status').filter({hasText:/Ready/}).waitFor()
 await nav('')
 await dialog.waitFor()
 assert(await dialog.getByRole('button',{name:'Cancel'}).evaluate(x=>x===document.activeElement))
 await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'})
 assert(await frame.evaluate(e=>e.isConnected))
 await page.evaluate(()=>history.back());await dialog.waitFor()
 await dialog.getByText('Cancel').click();await page.waitForURL(/pdf-editor$/)
 assert(await frame.evaluate(e=>e.isConnected))
 await page.keyboard.press('Control+k');await page.locator('.hk-launcher a').filter({hasText:'Document Scanner'}).click();await dialog.waitFor()
 await page.keyboard.press('Control+k');assert.equal(await page.locator('.hk-leave[open]').count(),1)
 await dialog.getByText('Continue anyway').click();await page.waitForURL(/document-scanner$/)
 assert(!(await frame.evaluate(e=>e.isConnected)))
 await nav('');await page.waitForURL(/#\/$/)
 assert.equal(await dialog.count(),0)
 console.log('PASS themed leave dialog: cancel focus, Esc, retained iframe, history cancellation, switcher confirmation, clean navigation')
}finally{await browser.close()}
