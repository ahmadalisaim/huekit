import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import { tools } from '../tools/catalog.js'
const originArg=process.argv[2]
const server=originArg ? null : await preview({ configFile:false, build:{outDir:process.env.DISCOVERY_DIST || 'dist'}, preview:{host:'127.0.0.1',port:0,open:false},logLevel:'error' })

const root=originArg || 'http://127.0.0.1:'+server.httpServer.address().port+'/'
const key='huekit.discovery.v1'
console.log('Discovery checks at '+root)
const namesByCategory=new Map()
for(const tool of tools){const names=namesByCategory.get(tool.category)||[];names.push(tool.title);namesByCategory.set(tool.category,names)}
const ready=page=>page.locator('#tool-grid .card').first().waitFor()
try {
 for(const [engine,cases] of [[chromium,[320,390,1280]],[webkit,[390]]]){
  const browser=await engine.launch(engine===chromium?{channel:process.env.BROWSER_CHANNEL||'msedge'}:{})
  try{
   for(const width of cases){
    const context=await browser.newContext({viewport:{width,height:800}})
    const page=await context.newPage();page.setDefaultTimeout(15000);console.log('Checking '+engine.name()+' @ '+width)
    try {
     const errors=[];page.on('pageerror',e=>errors.push(String(e)))
     await page.goto(root);await ready(page)
     assert.equal(await page.locator('#tool-shortcuts').isVisible(),false)
     assert.equal(await page.locator('.catalog-group').count(),namesByCategory.size)
     assert.equal(await page.locator('#tool-grid a').count(),tools.length)
     assert.equal(await page.locator('.dots button').count(),5)
     for(const [category,names] of namesByCategory){
      const section=page.locator('.catalog-group').filter({has:page.getByRole('heading',{name:category==='PDF'?'PDF tools':category==='Images'?'Image tools':category,exact:true})})
      assert.deepEqual(await section.locator('.card h4').allTextContents(),names)
     }
     await page.locator('#tool-grid [data-pin="image-toolkit"]').click()
     let pinned=page.locator('#tool-grid [data-pin="image-toolkit"]')
     assert.equal(await pinned.getAttribute('aria-pressed'),'true')

     assert.equal(await page.locator('#shortcut-links a').innerText(),'Image Toolkit')
     const pinState=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key)
     assert.deepEqual(pinState,{favorites:['image-toolkit'],recent:[]})
     await page.reload();await ready(page);assert.equal(await pinned.getAttribute('aria-pressed'),'true')
     const link=page.getByRole('region',{name:'Your tool shortcuts'}).getByRole('link',{name:'Image Toolkit',exact:true})
     await link.click();await page.waitForURL('**/tools/image-toolkit/')
     await page.goBack();await ready(page)
     await page.locator('#recent-tools').click()
     assert.equal(await page.locator('#shortcut-links a').innerText(),'Image Toolkit')
     await page.locator('#tool-categories').getByRole('button',{name:'Utilities',exact:true}).click()
     await page.locator('#tool-search').fill('wifi')
     assert.deepEqual(await page.locator('#tool-grid h4').allTextContents(),['QR Code Generator'])
     await page.locator('#tool-grid [data-tool="qr-code-generator"]').click()
     await page.waitForURL('**/tools/qr-code-generator/')
     await page.goto(root);await ready(page)
     await page.locator('#recent-tools').click()
     assert.deepEqual(await page.locator('#shortcut-links a').allTextContents(),['QR Code Generator','Image Toolkit'])
     await page.locator('#theme').click();await page.reload();await ready(page)
     assert.equal(await page.locator('html').evaluate(e=>e.classList.contains('dark')),true)
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
     await page.locator('#recent-tools').click()
     await page.locator('#clear-recent').click()
     assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key),{favorites:['image-toolkit'],recent:[]})
     await pinned.focus();await page.keyboard.press('Space')
     assert.equal(await pinned.getAttribute('aria-pressed'),'false')
     assert.equal(await page.locator('#tool-shortcuts').isVisible(),false)
     await page.evaluate(key=>localStorage.setItem(key,JSON.stringify({favorites:['../wrong','hue-pdf','hue-pdf'],recent:['<script>','pdf-editor']})),key)
     await page.reload();await ready(page)
     assert.deepEqual(await page.locator('#shortcut-links a').allTextContents(),['HuePDF'])
     await page.locator('#recent-tools').click()
     assert.deepEqual(await page.locator('#shortcut-links a').allTextContents(),['PDF Editor'])
     assert.deepEqual(errors,[])
    }finally{await context.close()}
   }
   const nojs=await browser.newContext({javaScriptEnabled:false}),p=await nojs.newPage()
   try {
    await p.goto(root)
    const actual=await p.locator('.fallback-catalog a').evaluateAll(as=>as.map(a=>a.getAttribute('href')))
    for(const t of tools)assert.ok(actual.includes(t.path),'No-script catalog missing '+t.title)
   }finally{await nojs.close()}
  }finally{await browser.close()}
 }
 console.log('Discovery: grouped tools, favorites, real navigation and recents, search/filter, clearing, keyboard, dark/mobile, slug filtering and no-script links passed in Edge and WebKit.')
}finally{if(server) await new Promise(resolve=>server.httpServer.close(resolve))}
