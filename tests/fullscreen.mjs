import {chromium} from 'playwright'
import assert from 'node:assert/strict'

const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
try{
 for(const fallback of [false,true]){
  const p=await browser.newPage({viewport:fallback?{width:390,height:844}:{width:1280,height:800}})
  p.setDefaultTimeout(12000)
  if(fallback)await p.addInitScript(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}))
  await p.goto(process.argv[2]||'http://127.0.0.1:5173/')
  await p.click('#sample')
  await p.click('#fullscreen')
  await p.waitForSelector('#viewer.expanded')
  if(!fallback)await p.waitForFunction(()=>document.fullscreenElement?.id==='viewer')
  const check=async()=>{
   const page=await p.locator('#preview').boundingBox()
   const button=await p.locator('#fullscreen').boundingBox()
   const {width,height}=p.viewportSize()
   assert.ok(button.y+button.height<=height && button.x+button.width<=width)
   assert.ok(page.y+page.height<=button.y && page.x>=0 && page.x+page.width<=width)
   assert.ok(Math.abs(page.width/page.height-480/610)<0.002)
   assert.ok(page.height>0.8*height || page.width>0.85*width)
  }
  await check()
  await p.keyboard.press('ArrowRight')
  await p.waitForSelector('#counter:text("2 / 3")')
  await p.click('#original')
  await check()
  if(fallback)await p.keyboard.press('Escape')
  else await p.click('#fullscreen')
  await p.waitForSelector('#viewer:not(.expanded)')
  assert.equal(await p.textContent('#counter'),'2 / 3')
  assert.equal(await p.textContent('#original'),'Show result')
  await p.click('#prev')
  await p.waitForSelector('#counter:text("1 / 3")')
  await p.close()
  console.log(fallback?'Mobile fallback passed':'Native fullscreen passed')
 }
}finally{await browser.close()}
