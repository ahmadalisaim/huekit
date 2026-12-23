import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {PDFDocument} from 'pdf-lib'
const link=new URL('tools/pdf-editor/',process.argv[2]||'http://127.0.0.1:5175/'),out=process.env.THUMB_SCREEN_DIR
const doc=await PDFDocument.create()
for(let n=1;n<=10;n++){const p=doc.addPage([420,610]);p.drawText('Review page '+n,{x:40,y:490,size:24})}
const bytes=Buffer.from(await doc.save())
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{for(const width of [1280,390,320])for(const dark of [false,true]){
 const page=await browser.newPage({viewport:{width,height:800}})
 await page.addInitScript(v=>localStorage.setItem('theme',v?'dark':'light'),dark)
 await page.goto(link.href);await page.waitForFunction(()=>!document.querySelector('#file').disabled)
 await page.setInputFiles('#file',{name:'sample.pdf',mimeType:'application/pdf',buffer:bytes})
 const wait=i=>page.waitForFunction(i=>document.querySelector('.thumb[aria-current=true]')?.dataset.index===String(i),i)
 const thumb=page.locator('.thumb[aria-current=true]')
 await wait(0);await page.locator('.thumb').nth(3).click();await wait(3)
 await page.evaluate(()=>{const s=document.querySelector('.scroll'),t=document.querySelector('[data-slot="6"]');s.scrollTop+=t.getBoundingClientRect().top-s.getBoundingClientRect().top});await wait(6)
 const styles=await thumb.evaluate(b=>{const s=getComputedStyle(b),other=getComputedStyle(b.previousElementSibling);return {border:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth],color:s.borderTopColor,shadow:s.boxShadow,base:s.backgroundColor,other:other.backgroundColor,text:s.color,otherText:other.color,paper:getComputedStyle(b.querySelector('canvas')).backgroundColor}})
 assert.equal(await thumb.textContent(),'Page 7');assert.equal(styles.paper,'rgb(255, 255, 255)')
 if(dark){assert.deepEqual(styles.border,['2px','2px','2px','2px']);assert.equal(styles.color,'rgb(196, 168, 255)');assert.equal(styles.shadow,'none');assert.equal(styles.base,styles.other);assert.equal(styles.text,styles.otherText)}
 if(out)await page.locator('#page-panel').screenshot({path:out+'/rail-'+width+'-'+(dark?'dark':'light')+'.png'})
 await page.close();console.log(width,(dark?'dark':'light'),'selected page 7 via scroll, manual click and palette checks passed')
}}finally{await browser.close()}
