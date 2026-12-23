import assert from 'node:assert/strict';
import {PDFDocument,decodePDFRawStream} from 'pdf-lib';
export async function gallery({page,origin,cdp,exported,choose,verifyShell}){
 let pane=await choose('merge-pdf-images');
 const collapse=page.getByRole('button',{name:'Collapse sidebar',exact:true});const expand=page.getByRole('button',{name:'Expand sidebar',exact:true});await collapse.click();await expand.waitFor();await page.waitForTimeout(300);const thin=await page.locator('.hk-rail').boundingBox();await page.locator('.hk-rail a.hk-nav[href="#/"]').click();await verifyShell();await expand.waitFor();pane=await choose('merge-pdf-images');await expand.waitFor();await expand.click();await collapse.waitFor();await page.waitForTimeout(300);assert((await page.locator('.hk-rail').boundingBox()).width>thin.width+40);console.log('PASS sidebar preference survives navigation and can expand');
 const fixture=async(name,labels)=>{const d=await PDFDocument.create();for(const t of labels)d.addPage([230,320]).drawText(t,{x:20,y:160});return {name,mimeType:'application/pdf',buffer:Buffer.from(await d.save())};};
 const labels=['Alpha','Bravo','Charlie','Delta','Echo','Foxtrot','Golf','Hotel','India'];
 await pane.locator('#files:enabled').setInputFiles(await fixture('sample.pdf',labels));await pane.locator('#merge:enabled').waitFor();
 await pane.locator('#view-pages').click();const rows=pane.locator('.page-item');await rows.first().waitFor();
 for(const target of [0,750,1640,1641]){
 if(target)await cdp.send('Emulation.setDeviceMetricsOverride',{width:target,height:880,mobile:false,deviceScaleFactor:1});
 if(target===1641){await collapse.click();await expand.waitFor();}await page.waitForTimeout(300);await rows.first().scrollIntoViewIfNeeded();await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const g=await pane.evaluate(()=>{const box=e=>{const r=e.getBoundingClientRect();return {x:r.left,right:r.right,y:r.top,width:r.width,height:r.height}};return {w:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,tiles:[...document.querySelectorAll('.page-item')].map(box),gaps:[...document.querySelectorAll('.page-gap')].map(box)};});
 const rail=await page.locator('.hk-rail').boundingBox(), frame=await page.locator('#hk-tool-frame').boundingBox();assert(frame.x>=rail.x+rail.width-1,'frame under desktop navigation');assert(frame.x+frame.width<=await page.evaluate(()=>innerWidth)+1,'frame overflows window');g.rail={right:0};
 const cols=g.tiles.filter(r=>Math.abs(r.y-g.tiles[0].y)<2).length;
 console.log('Gallery geometry',JSON.stringify({w:g.w,rail:g.rail.right,first:g.tiles[0].x,rightmost:Math.max(...g.tiles.map(r=>r.right)),cols}));
 assert(g.tiles.every(r=>r.x>=g.rail.right-1&&r.right<=g.w+1),'Pages overlap sidebar or leave workspace');
 assert(g.scroll<=g.w+1&&cols>=2&&cols<g.tiles.length);
 assert(g.tiles[cols].y>g.tiles[0].y&&Math.abs(g.tiles[cols].x-g.tiles[0].x)<2);
 assert.equal(g.gaps.length,labels.length+1);
 if(process.env.HUEKIT_SMOKE_SCREENSHOTS==='1')await page.screenshot({path:'.check-desktop-verify/gallery-'+(target||'default')+'.png'});
 }
 const g=await rows.evaluateAll(rs=>{const y=rs[0].getBoundingClientRect().y;return rs.filter(r=>Math.abs(r.getBoundingClientRect().y-y)<2).length});
 const chooser=page.waitForEvent('filechooser');await pane.getByRole('button',{name:'Insert files after page '+g,exact:true}).click();
 await (await chooser).setFiles(await fixture('insert.pdf',['Inserted']));await pane.waitForFunction(()=>document.querySelectorAll('.page-item').length===10&&!document.querySelector('#merge').disabled);
 const seq=()=>rows.evaluateAll(rs=>rs.map(r=>r.dataset.key));const pre=await seq();assert.equal(pre[g],'2-0');
 await rows.nth(g).dragTo(rows.nth(g-1));const actual=await seq();const expected=pre.slice();expected.splice(g-1,0,expected.splice(g,1)[0]);assert.deepEqual(actual,expected);
 const doc=await PDFDocument.load(await exported(()=>pane.locator('#merge').click(),'.pdf'));assert.equal(doc.getPageCount(),10);
 for(const [i,key] of expected.entries()){const label=key==='2-0'?'Inserted':labels[Number(key.split('-')[1])];const body=doc.getPage(i).node.Contents().asArray().map(r=>Buffer.from(decodePDFRawStream(doc.context.lookup(r)).decode()).toString()).join('');assert(body.toLowerCase().includes(Buffer.from(label).toString('hex')),i+': '+label);}
 console.log('PASS gallery bounds, multi-row wrap, exact insertion index, cross-row drag and exported content sequence');
}