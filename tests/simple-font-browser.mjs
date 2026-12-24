import {chromium,webkit} from 'playwright'
import {readFile} from 'node:fs/promises'
import {makeSimpleFixture} from './simple-font-fixture.mjs'
import {verifySimpleFontUI} from './simple-font-ui.mjs'
const edge=await chromium.launch({channel:'msedge'});let browser=edge
try{const fixture=await makeSimpleFixture(edge);if(process.env.SIMPLE_WEBKIT){await edge.close();browser=await webkit.launch()}
 for(const width of (process.env.SIMPLE_WEBKIT?[390]:[1280,320])){const page=await browser.newPage({viewport:{width,height:840},hasTouch:width<600,acceptDownloads:true});await page.goto(new URL('tools/pdf-editor/',process.argv[2]||'http://127.0.0.1:5331/').href)
 await verifySimpleFontUI({pane:page,fixture,download:async action=>{const wait=page.waitForEvent('download');await action();return readFile(await(await wait).path())}})
 console.log(width+'px: native grouped simple-font click/edit, missing glyph rejection, repeat occurrence, undo/redo and selectable export passed');await page.close()}
}finally{await browser.close()}
