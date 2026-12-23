// Render one thumbnail at a time; retain only a small LRU of Blob URLs and one PDF worker.
import * as pdfjs from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
pdfjs.GlobalWorkerOptions.workerSrc=worker
let active=null, generation=0, running=false
const waiting=new Map(), cache=new Map()
function closeActive(){if(active){active.task.destroy().catch(()=>{});active=null}}
export function reset(keep){
 generation++;waiting.clear();for(const [key,url] of cache){if(!keep.has(key)){URL.revokeObjectURL(url);cache.delete(key)}}
 if(!running)closeActive()
}
export function enqueue(item,img){
 const cached=cache.get(item.key)
 if(cached){cache.delete(item.key);cache.set(item.key,cached);img.src=cached;return}
 waiting.set(item.key,{item,img,g:generation});process()
}
export function cancel(key){waiting.delete(key)}
async function process(){
 if(running)return;running=true
 try{while(waiting.size){const [key,{item,img,g}]=waiting.entries().next().value;waiting.delete(key)
   if(!img.isConnected||g!==generation)continue
   const c=document.createElement('canvas'), ctx=c.getContext('2d',{alpha:false})
   try{
    if(item.e.kind==='pdf'){
      if(active?.id!==item.e.id){closeActive();const root=new URL(import.meta.env.DEV?'/node_modules/pdfjs-dist/':'../../converter-resources/',document.baseURI).href
        const task=pdfjs.getDocument({data:new Uint8Array(await item.e.file.arrayBuffer()),cMapUrl:root+'cmaps/',cMapPacked:true,standardFontDataUrl:root+'standard_fonts/',wasmUrl:root+'wasm/',iccUrl:root+'iccs/',isEvalSupported:false});const doc=await task.promise;active={id:item.e.id,doc,task}}
      const page=await active.doc.getPage(item.n+1);try{const base=page.getViewport({scale:1}),v=page.getViewport({scale:420/Math.max(base.width,base.height)});c.width=Math.max(1,Math.ceil(v.width));c.height=Math.max(1,Math.ceil(v.height));await page.render({canvasContext:ctx,viewport:v,background:'#fff'}).promise}finally{page.cleanup()}
    }else{
      const url=URL.createObjectURL(item.e.file), photo=new Image();try{photo.src=url;await photo.decode();const k=420/Math.max(photo.naturalWidth,photo.naturalHeight);c.width=Math.max(1,Math.round(photo.naturalWidth*k));c.height=Math.max(1,Math.round(photo.naturalHeight*k));ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(photo,0,0,c.width,c.height)}finally{URL.revokeObjectURL(url)}
    }
    const b=await new Promise(r=>c.toBlob(r,'image/jpeg',.84))
    if(b&&g===generation&&img.isConnected){const url=URL.createObjectURL(b);cache.set(key,url);img.src=url
      if(cache.size>64){const old=cache.keys().next().value;URL.revokeObjectURL(cache.get(old));cache.delete(old)}}
   }catch(err){if(g===generation&&img.isConnected){img.alt='Preview unavailable';img.title=err.message}}finally{c.width=c.height=1}
 }}finally{running=false;if(!waiting.size)closeActive()}
}
