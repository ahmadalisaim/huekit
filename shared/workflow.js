import './workflow-stage.css'
// File handoffs stay in the originating device and only happen on deliberate user actions.
const PDF='application/pdf', images=['image/jpeg','image/png','image/webp']
const input=(label,limit,types)=>Object.freeze({label,limit,types:Object.freeze(types)})
export const workflowTargets=Object.freeze({
  'pdf-editor':input('PDF Editor',100*1024*1024,[PDF]),
  'merge-pdf-images':input('Merge PDF & Images',100e6,[PDF,...images]),
  'reduce-pdf-size':input('Reduce PDF Size',60e6,[PDF]),
  'protect-pdf':input('Protect PDF',30e6,[PDF]),
  'unlock-pdf':input('Unlock PDF',30e6,[PDF]),
  'split-pdf':input('Split PDF',100*1024*1024,[PDF]),
  'pdf-converter':input('PDF Converter',50*1024*1024,[PDF]),
  'hue-pdf':input('HuePDF',100*1024*1024,[PDF]),
  'document-scanner':input('Document Scanner',30*1024*1024,images),
  'image-toolkit':input('Image Toolkit',100*1024*1024,images),
  'background-remover':input('Remove Background',25*1024*1024,images),
  'passport-photo-maker':input('Passport & ID Photo',25*1024*1024,images)
})
export const scanTargets=Object.freeze(Object.fromEntries(['pdf-editor','merge-pdf-images','reduce-pdf-size','protect-pdf'].map(id=>[id,workflowTargets[id]])))
const sources=Object.freeze({...Object.fromEntries(Object.entries(workflowTargets).map(([id,t])=>[id,t.label])),'batch-workspace':'Batch Workspace','qr-code-generator':'QR Code Generator','invoice-generator':'Invoice & Receipt Generator'})
const outputs=Object.freeze({'document-scanner':[PDF],'hue-pdf':[PDF],'pdf-editor':[PDF],'merge-pdf-images':[PDF],'reduce-pdf-size':[PDF],'split-pdf':[PDF],'unlock-pdf':[PDF],'invoice-generator':[PDF],'pdf-converter':['image/jpeg','image/png'],'image-toolkit':images,'background-remover':['image/png'],'passport-photo-maker':['image/png','image/jpeg',PDF],'qr-code-generator':['image/png',PDF],'batch-workspace':[PDF,...images]})
const has=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key)
export function resultTargets(source,file){
  if(!has(outputs,source)||!file||!outputs[source].includes(file.type)||!Number.isSafeInteger(file.size)||file.size<1)return []
  return Object.entries(workflowTargets).filter(([id,t])=>id!==source&&t.types.includes(file.type)&&file.size<=t.limit).map(([slug,t])=>({slug,label:t.label,limit:t.limit}))
}
function matches(source,target,file){return resultTargets(source,file).some(t=>t.slug===target)}
function slugAt(path,base){const rest=path.slice(base.length);if(!path.startsWith(base))return null;const m=rest.match(/^tools\/([a-z0-9-]+)\/(?:index\.html)?$/);return m&&has(sources,m[1])?m[1]:null}
const insideDesktop=()=>window!==parent&&new URLSearchParams(location.search).get('desktop-pane')==='1'
const rootPath=()=>new URL('../../',document.baseURI).pathname
const sameParent=()=>{
 try{if(parent===window||parent.location.origin!==location.origin)return false;const base=rootPath(),src=parent.location.pathname
 return insideDesktop()?src===base||src===base+'index.html':!!slugAt(src,base)&&slugAt(src,base)!=='protect-pdf'}catch{return false}
}
async function validatedFile(input){
 const bytes=new Uint8Array(await input.slice(0,12).arrayBuffer())
 const str=(i,n)=>String.fromCharCode(...bytes.slice(i,i+n))
 const ok=input.type===PDF?str(0,5)==='%PDF-':input.type==='image/jpeg'?bytes[0]===255&&bytes[1]===216:input.type==='image/png'?bytes[0]===137&&str(1,3)==='PNG':input.type==='image/webp'?str(0,4)==='RIFF'&&str(8,4)==='WEBP':false
 if(!ok)return null
 const ext=input.type===PDF?'pdf':input.type==='image/jpeg'?'jpg':input.type.split('/')[1]
 const name=typeof input.name==='string'?input.name.split(/[\\/]/).pop().replace(/[\x00-\x1f<>:"|?*]/g,'-').slice(0,120):''
 return new File([input],name&&name.toLowerCase().endsWith('.'+ext)?name:'HueKit-result.'+ext,{type:input.type})
}
// Fresh receivers only: never replace an open document or queue.
export function registerWorkflowReceiver(slug,empty,accept){
 if(!sameParent()||!has(workflowTargets,slug))return
 let pending=false,consumed=false
 Object.defineProperty(window,'HueKitWorkflowReceive',{value:async input=>{
   const t=workflowTargets[slug]
   if(pending||consumed||!sameParent()||!empty()||Object.prototype.toString.call(input)!=='[object File]'||!t.types.includes(input.type)||!Number.isSafeInteger(input.size)||input.size<5||input.size>t.limit)return false
   pending=true
   try{const file=await validatedFile(input);if(!file||file.size!==input.size||!empty())return false
      consumed=(await accept(file))===true;return consumed
   }catch{return false}finally{pending=false}
 }})
}
// For file-input based tools, use their normal validation and state-update path.
export function chooseWorkflowFile(input, file) {
  const dt = new DataTransfer()
  dt.items.add(file)
  input.files = dt.files
  input.dispatchEvent(new Event('change', {bubbles:true}))
  return input.files[0]?.size === file.size
}

function desktopHandoff(source,target,file) {
  return new Promise(resolve => {
    let settled = false
    const finish = ok => { if (!settled) { settled = true; clearTimeout(timer); resolve(ok === true) } }
    const timer = setTimeout(()=>finish(false), 120000)
    try {
      if (!sameParent() || parent.dispatchEvent(new CustomEvent('hk-workflow-request',{
        cancelable:true, detail:{source:window,sourceSlug:source,target,file,resolve:finish}
      }))) finish(false)
    } catch { finish(false) }
  })
}

function webHandoff(source,target,file) {
  // Stage before switching. Keep the original in its own tab memory on both success and failure.
  // Never send document bytes via URLs, storage, postMessage broadcasts, or a backend.
  return new Promise((resolve,reject)=>{
    let depth=0,ancestor=window;while(ancestor!==ancestor.parent){if(++depth>=3)return reject(Error('Return to the previous tool or save this result before opening another workspace. Your result is still here.'));ancestor=ancestor.parent}
    const route = new URL('../'+target+'/index.html',document.baseURI)
    const dlg=document.createElement('dialog'), frame=document.createElement('iframe')
    dlg.className='wf-stage'; dlg.setAttribute('aria-label',workflowTargets[target].label+' workspace')
    const bar=document.createElement('div'), label=document.createElement('span'), back=document.createElement('button')
    bar.className='wf-bar';label.setAttribute('role','status');label.textContent='Opening '+workflowTargets[target].label+'.'
    back.type='button'; back.textContent='Cancel';bar.append(back,label)
    frame.title=workflowTargets[target].label+' workspace';frame.style.visibility='hidden'
    dlg.append(bar,frame)
    let accepted=false,closed=false,seenLoad=false
    const close=reason=>{if(closed)return;closed=true;clearTimeout(timer);dlg.close();dlg.remove();if(!accepted){if(typeof reason==='string')reject(Error(reason+' '+(source==='document-scanner'?'Your scan is still here.':'Your result is still available in the original tool.')));else resolve(false)}}
    // Returning after import discards only the destination session, never the source scan.
    const askLeave=(go)=>{
      if(!accepted){close();return}
      if(dlg.querySelector('.wf-leave'))return
      const confirm=document.createElement('dialog');confirm.className='wf-leave'
      const h=document.createElement('h2'),p=document.createElement('p'),stay=document.createElement('button'),leave=document.createElement('button')
      h.textContent='Leave '+workflowTargets[target].label+'?';h.id='wf-leave-heading';confirm.setAttribute('aria-labelledby',h.id)
      p.textContent=source==='document-scanner'?'Download any changes you want to keep. Your original scan is still in the scanner.':'Download anything you want to keep before returning. Your original tool is unchanged.'
      stay.type=leave.type='button';stay.textContent='Cancel';leave.textContent='Continue anyway'
      stay.onclick=()=>confirm.close();leave.onclick=()=>{close();go?.()};confirm.addEventListener('close',()=>confirm.remove(),{once:true})
      confirm.append(h,p,stay,leave);dlg.append(confirm);confirm.showModal();stay.focus()
    }
    const timer=setTimeout(()=>close('The tool took too long to open.'),90000)
    back.onclick=()=>askLeave();dlg.oncancel=e=>{e.preventDefault();askLeave()}
    frame.addEventListener('load',async()=>{
      if(closed)return
      try{
        const win=frame.contentWindow
        if(seenLoad || !win || win.location.origin!==route.origin || win.location.pathname!==route.pathname) return close('Could not load the requested tool.')
        seenLoad=true
        for(let i=0;i<80 && !closed && typeof win.HueKitWorkflowReceive!=='function';i++)await new Promise(r=>setTimeout(r,75))
        if(closed)return
        if(typeof win.HueKitWorkflowReceive!=='function')return close('The tool did not finish starting.')
        if(!await win.HueKitWorkflowReceive(file))return close('The tool could not open this file.')
        if(closed)return
        clearTimeout(timer);accepted=true;back.textContent=source==='document-scanner'?'Back to scan':'Back to '+sources[source]
        label.textContent='Opened from '+sources[source];frame.style.visibility='visible';frame.focus()
        // The user can return to the hub normally without nesting another app inside this frame.
        win.document.addEventListener('click',e=>{
          const a=e.target.closest?.('a[href]');if(!a||a.hasAttribute('download')||e.ctrlKey||e.metaKey||e.shiftKey)return
          const u=new URL(a.href)
          if(u.origin===location.origin && (u.pathname===rootPath()||u.pathname===rootPath()+'index.html')){
            e.preventDefault();askLeave(()=>location.assign(u.href))
          }
        })
        resolve(true)
      }catch{close('Could not open the requested tool.')}
    })
    frame.src=route.href;document.body.append(dlg);dlg.showModal()
  })
}

export async function openResultIn(source,target,file){
 if(slugAt(location.pathname,rootPath())!==source||!matches(source,target,file))throw Error('Choose a compatible tool and a result within its file-size limit.')
 const input=await validatedFile(file)
 if(!input)throw Error('The result is not a supported file.')
 return insideDesktop()?await desktopHandoff(source,target,input):await webHandoff(source,target,input)
}
export async function openScanIn(target,file){
 if(!has(scanTargets,target))throw Error('Choose a supported tool.')
 const {limit,label}=scanTargets[target]
 if(file.size>limit)throw Error(label+' cannot open a scan this large. Choose a lower export quality or fewer pages; your scan is still here.')
 if(!await openResultIn('document-scanner',target,file))throw Error('The scan was not opened in '+label+'. Your pages are still here.')
}
