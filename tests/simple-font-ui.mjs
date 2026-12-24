import assert from 'node:assert/strict'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
export async function verifySimpleFontUI({pane,fixture,download}){
 await pane.locator('#file:enabled').setInputFiles({name:'synthetic-simple-font.pdf',mimeType:'application/pdf',buffer:Buffer.from(fixture.bytes)})
 await pane.locator('#status').filter({hasText:'Ready'}).waitFor()
 await pane.locator('#native-text').click()
 const repeats=pane.getByRole('button',{name:'Edit: ALPHA BETA',exact:true});await repeats.first().waitFor();assert.equal(await repeats.count(),2)
 const target=repeats.nth(1)
 await target.click();await pane.locator('#native-input').fill('ALPHA \u2603');await pane.locator('#native-input').press('Enter')
 await pane.locator('#status').filter({hasText:'glyph'}).waitFor();assert(await pane.locator('#native-input').isVisible());await pane.locator('#native-input').press('Escape')
 await target.click();await pane.locator('#native-input').fill('BETA ALPHA');await pane.locator('#native-input').press('Enter')
 await pane.getByRole('button',{name:'Edit: BETA ALPHA',exact:true}).waitFor();assert.equal(await repeats.count(),1)
 await pane.locator('#undo').click();await repeats.nth(1).waitFor()
 await pane.locator('#redo').click();await pane.getByRole('button',{name:'Edit: BETA ALPHA',exact:true}).waitFor()
 const mac=pane.getByRole('button',{name:'Edit: GAMMA DELTA',exact:true});await mac.click();await pane.locator('#native-input').fill('DELTA GAMMA');await pane.locator('#native-input').press('Enter')
 await pane.getByRole('button',{name:'Edit: DELTA GAMMA',exact:true}).waitFor()
 const result=await download(()=>pane.locator('#export').click())
 const task=getDocument({data:Uint8Array.from(result),isEvalSupported:false,useSystemFonts:true}),pdf=await task.promise
 try{const text=(await(await pdf.getPage(1)).getTextContent()).items.filter(i=>i.str?.trim()).map(i=>({s:i.str.replace(/\s/g,''),x:i.transform[4],y:i.transform[5]}));assert.equal(text.filter(t=>t.s==='ALPHABETA').length,1);assert(text.some(t=>t.s==='ALPHABETA'&&t.y===720));assert(text.some(t=>t.s==='BETAALPHA'&&t.y===680));assert(text.some(t=>t.s==='DELTAGAMMA'&&t.y===620));assert(text.some(t=>t.s==='TABLEVALUE'));assert(text.some(t=>t.s==='SAMEPOSITION'))}
 finally{await task.destroy()}
}
