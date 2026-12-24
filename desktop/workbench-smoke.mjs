import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {unzipSync} from 'fflate'
export async function workbenchSmoke({page,cdp,choose,usePane,verifyShell,png,file,temp,exported,PDFDocument}){
 const home=page.locator('.hk-rail a.hk-nav[href="#/"]'), back=()=>page.getByRole('dialog',{name:/^Leave /}).getByRole('button',{name:'Continue anyway'}).click()
 await home.click();await page.locator('#tool-grid').waitFor()
 const pin=page.getByRole('button',{name:'Pin PDF Editor',exact:true});await pin.click()
 const filter=n=>page.locator('.hk-library-filters').getByRole('button',{name:n,exact:true})
 await filter('Favorites').click();assert.equal(await page.locator('#tool-grid a').count(),1);await filter('All tools').click()
 const filename=path.join(temp,'native-drop-fixture.pdf');await fs.writeFile(filename,file.buffer)
 const hit=await page.locator('.hk-dashboard-head').boundingBox();const params={x:Math.round(hit.x+hit.width/2),y:Math.round(hit.y+hit.height/2),data:{items:[],files:[filename],dragOperationsMask:1}}
 await cdp.send('Input.dispatchDragEvent',{type:'dragEnter',...params});await cdp.send('Input.dispatchDragEvent',{type:'dragOver',...params});await cdp.send('Input.dispatchDragEvent',{type:'drop',...params})
 const choices=page.getByRole('dialog',{name:'Open with',exact:true});await choices.waitFor();assert.equal(await choices.getByRole('button',{name:'Document Scanner',exact:true}).count(),0)
 await choices.getByRole('button',{name:'Batch Workspace',exact:true}).click()
 await page.waitForURL(/#\/tools\/batch-workspace$/);const batch=await usePane('batch-workspace');await batch.locator('#queue').getByText('native-drop-fixture.pdf').waitFor()
 await batch.locator('#files').setInputFiles({name:'second.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
 await batch.locator('#pdfAction').selectOption('convert');await batch.locator('#pdfFormat').selectOption('txt');await batch.locator('#run').click()
 await batch.locator('#zip').filter({visible:true}).waitFor();await batch.waitForFunction(()=>document.querySelectorAll('#queue .download').length===2)
 const archive=await exported(()=>batch.locator('#zip').click(),'.zip');const contents=unzipSync(archive);assert.equal(Object.keys(contents).length,2)
 const txt=Object.keys(contents).find(n=>n.endsWith('.txt')),pic=Object.keys(contents).find(n=>n.endsWith('.png'));assert(txt&&pic);assert.match(new TextDecoder().decode(contents[txt]),/Synthetic word 2764/);assert.equal(contents[pic][0],137)
 await page.locator('.hk-rail a[href="#/tools/document-scanner"]').click();await back();const scan=await usePane('document-scanner')
 const img={name:'one.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};await scan.locator('#files').setInputFiles([img,{...img,name:'two.png'}]);await scan.locator('#finish').click()
 await scan.locator('#ocr-enable').check();await scan.locator('.workflow-menu summary').click();let autoDownloads=0;page.on('download',()=>autoDownloads++)
 await scan.locator('[data-workflow="pdf-editor"]').click()
 await page.waitForURL(/#\/tools\/pdf-editor$/,{timeout:100000});const edit=await usePane('pdf-editor');await edit.waitForFunction(()=>/1\s*\/\s*2/.test(document.querySelector('#counter')?.textContent));assert.equal(autoDownloads,0)
 await edit.locator('#find-query').fill('Synthetic');await edit.locator('.find-result').first().waitFor()
 await page.locator('.hk-rail a.hk-nav[href="#/"]').click();const guard=page.getByRole('dialog',{name:'Leave PDF Editor?'});await guard.getByText('Cancel').click();assert(!edit.isDetached())
 await edit.locator('#text').click();await edit.locator('#marks').click({position:{x:50,y:80}});await edit.locator('#inline-text').fill('Workflow edit');await page.keyboard.press('Enter')
 const edited=await exported(()=>edit.locator('#export').click(),'.pdf');assert.equal((await PDFDocument.load(edited)).getPageCount(),2)
 await page.locator('.hk-rail a.hk-nav[href="#/"]').click();await back();await filter('Recent').click();assert.match(await page.locator('#tool-grid').innerText(),/PDF Editor/);await filter('All tools').click()
 await page.keyboard.press('F6');assert(await page.locator('.hk-rail').evaluate(e=>e.contains(document.activeElement)));await page.keyboard.press('F6')
 await page.locator('#tool-search').focus();await page.keyboard.press('o');assert.equal(await page.locator('#tool-search').inputValue(),'o')
 await page.locator('.hk-dashboard-head').click();const fc=page.waitForEvent('filechooser');await page.keyboard.press('Control+o');await (await fc).setFiles(filename);await choices.waitFor();await choices.getByText('Cancel').click()
 await verifyShell();console.log('PASS native file-backed workbench drop, grouped choices, mixed batch ZIP bytes, scanner OCR to editor, unsaved cancel, explicit two-page export, favorites/recent, F6 and Ctrl+O.')
}
