import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
export async function resultHandoffSmoke({page,choose,usePane,verifyShell,file,temp,exported,PDFDocument}){
 const source=await choose('merge-pdf-images')
 await source.locator('#files').setInputFiles([file,{...file,name:'second.pdf'}]);await source.locator('#merge:enabled').waitFor()
 const open=async(from,target,id)=>{
  await from.locator('.hk-open-result:visible').first().click()
  assert.equal(await from.locator('.hk-result-chooser button').filter({hasText:'Cancel'}).count(),1)
  await from.locator('.hk-result-chooser').getByRole('button',{name:target,exact:true}).click()
  await page.waitForURL(new RegExp('#/tools/'+id+'$'),{timeout:85000})
  const dst=await usePane(id);assert(from.isDetached());await verifyShell();return dst
 }
 const split=await open(source,'Split PDF','split-pdf')
 await split.locator('#count').filter({hasText:'2 pages'}).waitFor()
 await split.locator('#range').fill('2');await split.locator('#generate').click()
 const editor=await open(split,'PDF Editor','pdf-editor')
 await editor.locator('#status').filter({hasText:'Ready'}).waitFor()
 assert.match(await editor.locator('#counter').textContent(),/1\s*\/\s*1/)
 await page.locator('.hk-rail a[href="#/tools/qr-code-generator"]').click()
 const guard=page.getByRole('dialog',{name:'Leave PDF Editor?'});await guard.getByText('Cancel').click();assert(!editor.isDetached())
 const bytes=await exported(()=>editor.locator('#export').click(),'.pdf');assert.equal((await PDFDocument.load(bytes)).getPageCount(),1)
 await page.locator('.hk-rail a[href="#/tools/qr-code-generator"]').click();await guard.getByText('Continue anyway').click();const qr=await usePane('qr-code-generator');await qr.locator('input[name=url]').fill('https://example.com/synthetic')
 const image=await open(qr,'Image Toolkit','image-toolkit')
 assert.match(await image.locator('#items').innerText(),/huekit-qr.png/)
 await verifyShell();console.log('PASS packaged manual result handoffs: merge to split, split to editor, QR to image toolkit, leave cancel and actual downloadable PDF')
}
