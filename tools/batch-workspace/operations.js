// Each operation uses an existing local HueKit engine. Nothing is transmitted.
const MiB=1024*1024
export const INPUT_LIMIT=100*MiB, OUTPUT_LIMIT=100*MiB, ZIP_LIMIT=32*MiB
export function kind(f){if(/\.pdf$/i.test(f.name)||f.type==='application/pdf')return 'pdf';if(/\.(?:jpe?g|png|webp)$/i.test(f.name)||['image/jpeg','image/webp','image/png'].includes(f.type))return 'image';return null}
export function makeName(source,suffix,ext,used){
 let base=source.replace(/\.[^.]*$/,'').replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,'-').replace(/^[. ]+|[. ]+$/g,'').slice(0,72)||'file'
 if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base))base='file-'+base
 let name,i=0;do{name=base+suffix+(i?'-'+(i+1):'')+'.'+ext;i++}while(used.has(name.toLowerCase()))
 used.add(name.toLowerCase());return name
}
const abortError=()=>new DOMException('Stopped.','AbortError')
function check(signal){if(signal.aborted)throw abortError()}

// Reuses a warm worker per operation key across a batch run so WASM engines
// (QPDF, pdf-lib) compile once instead of once per file.
export function createBatchSession(){
 const pool=new Map()
 return {
  get(key,create){
   let w=pool.get(key)
   if(!w){w=create();pool.set(key,w)}
   return w
  },
  drop(key){
   const w=pool.get(key)
   if(w){w.terminate();pool.delete(key)}
  },
  close(){
   for(const w of pool.values())w.terminate()
   pool.clear()
  }
 }
}

async function workerTask(session,key,create,data,signal,say){
 check(signal)
 const w=session?session.get(key,create):create()
 let onAbort,timer,failed=false
 try{return await new Promise((ok,no)=>{
  onAbort=()=>{failed=true;no(abortError())}
  signal.addEventListener('abort',onAbort,{once:true})
  timer=setTimeout(()=>{failed=true;no(Error('Processing timed out. Try a smaller file.'))},120000)
  w.onerror=()=>{failed=true;no(Error('This file could not be processed on this device.'))}
  w.onmessage=({data:r})=>{if(r.progress){say(r.progress);return}if(r.error)no(Error(r.error));else ok(r)}
  w.postMessage(data)
 })}finally{
  clearTimeout(timer)
  signal.removeEventListener('abort',onAbort)
  w.onmessage=null;w.onerror=null
  if(!session)w.terminate()
  else if(failed)session.drop(key)
 }
}

export async function processOne({file,type},s,signal,say,tally,session){
 check(signal);if(!file.size)throw Error('Empty file.')
 if(type==='image'){
  if(typeof OffscreenCanvas!=='undefined'&&typeof createImageBitmap==='function'&&typeof Worker!=='undefined'){
   say('Encoding image…')
   const r=await workerTask(session,'img',()=>new Worker(new URL('../image-toolkit/worker.js',import.meta.url),{type:'module'}),{id:0,file,settings:{format:s.imageFormat,mode:'percent',percent:s.scale,crop:[0,0,0,0],quality:s.quality}},signal,say)
   check(signal);return {blob:r.blob,ext:r.blob.type==='image/jpeg'?'jpg':r.blob.type.split('/')[1],suffix:'-edited',note:r.width+' × '+r.height+' px'}
  }
  const {transform}=await import('../image-toolkit/engine.js');check(signal)
  say('Encoding image…');const {blob,width,height}=await transform(file,{format:s.imageFormat,mode:'percent',percent:s.scale,crop:[0,0,0,0],quality:s.quality})
  check(signal);return {blob,ext:blob.type==='image/jpeg'?'jpg':blob.type.split('/')[1],suffix:'-edited',note:width+' × '+height+' px'}
 }
 if(type!=='pdf')throw Error('Choose a PDF, JPG, PNG or WebP.')
 const qpdfEngine=new URL('../../protect-pdf/index.js',document.baseURI).href
 if(s.pdfAction==='reduce'){
  say('Reducing PDF…')
  const r=await workerTask(session,'reduce',()=>new Worker(new URL('../reduce-pdf-size/worker.js',import.meta.url),{type:'module'}),{file,level:s.level,engine:qpdfEngine},signal,say)
  if(!r.bytes)return {unchanged:true,note:'Already as small with this setting; keep your original.'}
  return {blob:new Blob([r.bytes],{type:'application/pdf'}),ext:'pdf',suffix:'-smaller',note:Math.round((1-r.size/file.size)*100)+'% smaller'}
 }
 if(s.pdfAction==='extract'){
  const {inspect,plan,split}=await import('../split-pdf/core.js');check(signal);say('Reading pages…')
  const src=await inspect(new Uint8Array(await file.arrayBuffer()));check(signal);const groups=plan('extract',s.range,src.getPageCount());say('Copying selected pages…')
  const [data]=await split(src,groups);check(signal)
  return {blob:new Blob([data],{type:'application/pdf'}),ext:'pdf',suffix:'-pages',note:groups[0].length+' selected page(s)'}
 }
 if(s.pdfAction==='protect'){
  say('Encrypting locally…')
  const r=await workerTask(session,'protect',()=>new Worker(new URL('../protect-pdf/worker.js',import.meta.url),{type:'module'}),{file,password:s.password,engine:qpdfEngine},signal,say)
  return {blob:new Blob([r.output],{type:'application/pdf'}),ext:'pdf',suffix:'-protected',note:'Opening password required'}
 }
 if(s.pdfAction==='unlock'){
  say('Removing password locally…')
  const r=await workerTask(session,'unlock',()=>new Worker(new URL('../unlock-pdf/worker.js',import.meta.url),{type:'module'}),{action:'decrypt',file,password:s.password,engine:qpdfEngine},signal,say)
  return {blob:new Blob([r.output],{type:'application/pdf'}),ext:'pdf',suffix:'-unlocked',note:'Password removed'}
 }
 if(s.pdfAction==='convert'){
  const {convertFile}=await import('../pdf-converter/convert.js');check(signal);const j={cancelled:false,task:null,pages:tally.pages,wordMode:'editable',range:'',ocr:false}
  const stop=()=>{j.cancelled=true;j.task?.destroy().catch(()=>{})};signal.addEventListener('abort',stop,{once:true})
  try{const r=await convertFile(file,s.pdfFormat,'Converted document',j,say);check(signal);return {blob:r.blob,ext:r.ext,suffix:'-converted',note:r.warning||'Converted'}}
  catch(e){if(signal.aborted)throw abortError();if(e?.name==='PasswordException')throw Error('Protected PDF. Choose an unprotected original.');throw e}
  finally{tally.pages=j.pages;signal.removeEventListener('abort',stop)}
 }
 throw Error('Unsupported operation.')
}