import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {chromium} from 'playwright'
import {payload,matrix,render,inks} from '../tools/qr-code-generator/engine.js'
const require=createRequire(import.meta.url),decoder=process.env.QR_TEST_DECODER||require.resolve('jsqr')
const external=process.argv[2]||process.env.HUEKIT_TEST_URL
// Serve only this tool's assets when testing standalone; do not expose the checkout.
let server
if(!external){
 const {createServer}=await import('node:http')
 server=createServer(async(req,res)=>{
  let p=new URL(req.url,'http://127.0.0.1').pathname
  if(p==='/tools/qr-code-generator/')p+='index.html'
  if(p==='/hub-mark.svg')p='/public/hub-mark.svg'
  if(!/^\/(?:tools\/qr-code-generator\/(?:index\.html|app\.js|engine\.js|pdf\.js|qr\.css|vendor\/(?:qrcode\.mjs|NOTICE\.txt))|shared\/(?:tool-header|workflow|workflow-results|dropzone|workflow-stage)\.(?:js|css)|public\/hub-mark\.svg|hub-theme\.js|tool-theme\.css)$/.test(p)){res.writeHead(404).end();return}
  try{const bytes=await readFile(new URL('..'+p,import.meta.url));res.setHeader('content-type',p.endsWith('.txt')?'text/plain':p.endsWith('.html')?'text/html':p.endsWith('.css')?'text/css':p.endsWith('.svg')?'image/svg+xml':'text/javascript');res.end(bytes)}catch{res.writeHead(404).end()}
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
}
const home=new URL(external||('http://127.0.0.1:'+server.address().port+'/'))
const target=new URL('tools/qr-code-generator/',home)
assert.throws(()=>matrix('x'.repeat(1274),'H'),/Too much/)
assert.equal(matrix('x'.repeat(1273),'H').getModuleCount(),177)
assert.throws(()=>render(matrix('valid'),'#eeeeee'),/high-contrast/)
assert.throws(()=>payload({kind:'url',url:'javascript:alert(1)'}),/full URL/)
assert.equal(payload({kind:'wifi',ssid:'open',security:'nopass',password:'ignored',hidden:false}),'WIFI:T:nopass;S:open;;')
for(const ink of Object.values(inks)){const lum=ink.slice(1).match(/../g).map(c=>parseInt(c,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);assert.ok(1.05/(.05+lum[0]*.2126+lum[1]*.7152+lum[2]*.0722)>=7)}
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try {
 for(const width of [320,390,1280]){
  const page=await browser.newPage({viewport:{width,height:760},acceptDownloads:true});const errors=[],requests=[]
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()))
  await page.goto(target.href,{waitUntil:'domcontentloaded'});await page.addScriptTag({path:decoder})
  const at=n=>page.locator('[name="'+n+'"]'),sel=(n,v)=>at(n).selectOption(v),fill=(n,v)=>at(n).fill(v)
  const ready=()=>page.waitForFunction(()=>document.querySelector('#png').hasAttribute('href'))
  await fill('url','https://example.com/first-click');await ready();const first=page.waitForEvent('download');await page.locator('#png').click();assert.equal((await first).suggestedFilename(),'huekit-qr.png')
  const decode=async()=>{await ready();return page.evaluate(()=>{const c=document.querySelector('#qr-output'),data=c.getContext('2d').getImageData(0,0,c.width,c.height);return window.jsQR(data.data,data.width,data.height)?.data})}
  for(const dark of [false,true]){
   if(dark)await page.locator('#theme').click()
   await sel('kind','url');await fill('url','https://example.org/hue?x=1&y=2');assert.equal(await decode(),'https://example.org/hue?x=1&y=2')
   await sel('kind','text');await fill('text','  Café 日本語 💜\nLine two');assert.equal(await decode(),'  Café 日本語 💜\nLine two')
   await sel('kind','wifi');await fill('ssid','A;B:C');await fill('password','p,a\\ss"');await at('hidden').check();assert.equal(await decode(),'WIFI:T:WPA;S:A\\;B\\:C;P:p\\,a\\\\ss\\";H:true;;')
   await sel('kind','contact');await fill('given','Ada');await fill('family','Lovelace');await fill('email','ada@example.org');assert.equal(await decode(),'BEGIN:VCARD\r\nVERSION:3.0\r\nN:Lovelace;Ada;;;\r\nFN:Ada Lovelace\r\nEMAIL:ada@example.org\r\nEND:VCARD\r\n')
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   assert.ok(await page.evaluate(()=>!Object.entries(localStorage).some(([k,v])=>v.includes('Lovelace')||v.includes('A;B:C'))))
  }
  await sel('kind','text');await fill('text','Download проверка');await page.locator('summary').click();await sel('ink','Forest');await sel('ecc','H');await ready()
  for(const ext of ['png','svg']){
   const dl=page.waitForEvent('download');await page.locator('#'+ext).click();const file=await dl;assert.equal(file.suggestedFilename(),'huekit-qr.'+ext)
   const buf=await readFile(await file.path())
   const val=await page.evaluate(async({ext,bytes})=>{const img=new Image();img.src='data:image/'+(ext==='png'?'png':'svg+xml')+';base64,'+bytes;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const g=c.getContext('2d');g.drawImage(img,0,0);const pix=g.getImageData(0,0,c.width,c.height);return window.jsQR(pix.data,pix.width,pix.height)?.data},{ext,bytes:buf.toString('base64')})
   assert.equal(val,'Download проверка')
  }
  await fill('text','x'.repeat(1400));await page.getByText('Too much content',{exact:false}).waitFor();assert.equal(await page.locator('#png').getAttribute('href'),null);assert.equal(await page.locator('#png').getAttribute('aria-disabled'),'true')
  assert.deepEqual(errors,[]);assert.ok(requests.every(url=>url.startsWith(home.origin+'/')||url.startsWith('data:')||url.startsWith('blob:')))
  await page.close()
 }
 console.log('QR generator: decoding all four modes, exported PNG/SVG, capacity, contrast, responsive light/dark and local-only checks passed')
}finally{await browser.close();server?.close()}
