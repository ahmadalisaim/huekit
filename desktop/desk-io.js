// Desktop files arrive through WebView2's OS file-drop surface. No arbitrary path,
// shell execution or blanket filesystem permission is needed by any tool.
export const pickers={
 'hue-pdf':'#file','pdf-editor':'#file','pdf-converter':'#file','reduce-pdf-size':'#file',
 'document-scanner':'#files','merge-pdf-images':'#files','split-pdf':'#file','protect-pdf':'#file','unlock-pdf':'#file',
 'image-toolkit':'#files','background-remover':'#file','passport-photo-maker':'#file','batch-workspace':'#files'
}
const pdf=['pdf'],img=['jpg','jpeg','png','webp']
const allowed={'hue-pdf':pdf,'pdf-editor':pdf,'pdf-converter':pdf,'reduce-pdf-size':pdf,'split-pdf':pdf,'protect-pdf':pdf,'unlock-pdf':pdf,
 'merge-pdf-images':[...pdf,...img],'document-scanner':img,'image-toolkit':img,'background-remover':img,'passport-photo-maker':img,'batch-workspace':[...pdf,...img]}
const multiple=new Set(['document-scanner','pdf-converter','merge-pdf-images','image-toolkit','batch-workspace'])
const ext=f=>String(f?.name||'').split('.').pop().toLowerCase()
export const fits=(id,files)=>files.length>0&&(files.length===1||multiple.has(id))&&files.every(f=>allowed[id]?.includes(ext(f)))
export function loadFilesInto(frame,id,files){
 const win=frame?.contentWindow,doc=frame?.contentDocument,field=doc?.querySelector(pickers[id]||'no-input')
 if(!win||!field||field.disabled||!fits(id,files))return false
 const dt=new win.DataTransfer();for(const f of files)dt.items.add(f)
 field.files=dt.files;field.dispatchEvent(new win.Event('change',{bubbles:true}));return true
}
export function armDrop(doc,onDrop){
 const hasFiles=e=>Array.from(e.dataTransfer?.types||[]).includes('Files')
 const stop=e=>{e.preventDefault();e.stopImmediatePropagation()}
 let depth=0
 const clear=()=>{depth=0;doc.documentElement.classList.remove('hk-drag-files')}
 doc.addEventListener('dragenter',e=>{if(!hasFiles(e))return;stop(e);depth++;doc.documentElement.classList.add('hk-drag-files')},true)
 doc.addEventListener('dragover',e=>{if(!hasFiles(e))return;stop(e);e.dataTransfer.dropEffect='copy'},true)
 doc.addEventListener('dragleave',e=>{if(!hasFiles(e))return;depth--;if(depth<=0||!e.relatedTarget)clear()},true)
 doc.addEventListener('drop',e=>{if(!hasFiles(e))return;stop(e);clear();const files=Array.from(e.dataTransfer.files);if(files.length)onDrop(files)},true)
 doc.addEventListener('dragend',clear,true)
}
function busyState(d,id){
 const q=s=>d.querySelector(s),on=s=>!!q(s),text=s=>q(s)?.textContent?.trim()||''
 const status=text('#status'), states={
 'pdf-converter':()=>on('#run[aria-busy=true]'),
 'pdf-editor':()=>on('#studio[inert]')||on('body[data-desktop-busy=true]'),
 'image-toolkit':()=>on('#files:disabled'),
 'merge-pdf-images':()=>on('#files:disabled'),
 'document-scanner':()=>on('#pick:disabled'),
 'reduce-pdf-size':()=>on('#cancel:not([hidden])'),
 'split-pdf':()=>on('#choose:disabled'),
 'background-remover':()=>on('#cancel:not([hidden])')||on('#save:not([hidden]):disabled')||status==='Opening image.',
 'passport-photo-maker':()=>on('#cancel-bg:not([hidden])'),
 'qr-code-generator':()=>status==='Preparing preview.',
 'invoice-generator':()=>on('#download-pdf[aria-busy=true]'),
 'protect-pdf':()=>on('#file:disabled'),
 'unlock-pdf':()=>on('#file:disabled'),
 'hue-pdf':()=>on('.layout[inert]')||/^Preparing /i.test(text('#download')),
 'batch-workspace':()=>on('#run[aria-busy=true],#queue[aria-busy=true],:root[data-busy=true]')
 }
 const busy=states[id]?.()||false,msg=id==='hue-pdf'?text('#download'):status
 const m=/\b(\d+)\s+(?:of|\/)\s*(\d+)\b/i.exec(msg)
 return {busy,step:m&&+m[2]>0&&+m[1]<=+m[2]?[+m[1],+m[2]]:null}
}
export function monitorProgress(frame,id){
 const d=frame?.contentDocument, meter=document.querySelector('#hk-job-meter')
 if(!d||!meter)return ()=>{}
 const bar=meter.querySelector('progress'),label=meter.querySelector('span')
 let raf,previous=''
 const refresh=()=>{
  const {busy,step}=busyState(d,id),key=JSON.stringify([busy,step]);if(previous===key)return;previous=key
  meter.hidden=!busy
  if(step){bar.max=step[1];bar.value=step[0]}else bar.removeAttribute('value')
  label.textContent=busy?(step?'Processing '+step[0]+' of '+step[1]:'Processing locally'):''
  meter.title=label.textContent
 }
 const observer=new MutationObserver(()=>{if(!raf)raf=requestAnimationFrame(()=>{raf=null;refresh()})})
 observer.observe(d.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['disabled','aria-busy','inert','hidden','data-desktop-busy','data-busy']})
 refresh();return ()=>{observer.disconnect();cancelAnimationFrame(raf);meter.hidden=true}
}
export function shortcut(e,dispatch){
 if(e.defaultPrevented||e.isComposing||e.repeat||e.altKey||e.shiftKey)return
 const k=e.key.toLowerCase(),isText=e.target?.closest?.('input:not([type=file]):not([type=button]),textarea,select,[contenteditable=true]')
 if(e.ctrlKey&&!e.metaKey&&k==='k'){e.preventDefault();dispatch('switch');return}
 if(isText||e.target?.ownerDocument?.querySelector('dialog[open],:popover-open'))return
 if(e.ctrlKey&&!e.metaKey&&k==='o'){e.preventDefault();dispatch('open')}
 else if(!e.ctrlKey&&!e.metaKey&&k==='f6'){e.preventDefault();dispatch('focus')}
}
