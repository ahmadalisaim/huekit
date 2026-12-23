import {chromium} from 'playwright'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const mime={'.html':'text/html','.css':'text/css','.js':'application/javascript','.mjs':'application/javascript','.svg':'image/svg+xml','.woff2':'font/woff2'}
const dir=path.resolve('dist'),server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost'),route=decodeURIComponent(u.pathname);if(!route.startsWith('/huekit/'))throw Error()
 const file=path.resolve(dir,route.slice(8)+(route.endsWith('/')?'index.html':''));if(!file.startsWith(dir+path.sep))throw Error()
 const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'}).end(bytes)
}catch{res.writeHead(404).end()}})
let base=process.argv[2];if(!base){await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port+'/huekit/'}
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{for(const width of [1280,320]){for(const dark of [false,true]){
 const page=await browser.newPage({viewport:{width,height:800}});await page.addInitScript(v=>localStorage.setItem('theme',v?'dark':'light'),dark)
 for(const tool of ['document-scanner','hue-pdf','merge-pdf-images','pdf-converter','pdf-editor','reduce-pdf-size']){
  await page.goto(new URL('tools/'+tool+'/',base).href);const a=page.locator('body>header a[href="../../"]'),logo=a.locator('img');assert.equal(await logo.count(),1,tool)
  assert.ok(await a.isVisible());assert.match(await a.getAttribute('aria-label')||await a.textContent(),/HueKit/i)
  assert.ok(await logo.evaluate(async im=>{await im.decode();return im.naturalWidth>0&&im.currentSrc.endsWith('/huekit/hub-mark.svg')}))
  const header=await page.locator('body>header').evaluate(el=>({right:Math.max(...Array.from(el.querySelectorAll('a,button,strong')).filter(x=>x.offsetWidth).map(x=>x.getBoundingClientRect().right)),width:innerWidth}));assert.ok(header.right<=header.width+1,tool+' header overflow '+JSON.stringify(header))
  await a.click();assert.equal(new URL(page.url()).pathname,new URL(base).pathname)
 }await page.close();console.log(width+'px '+(dark?'dark':'light')+': all six tool headers display one hub logo, fit and navigate home')
}}}finally{await browser.close();if(server.listening)server.close()}
