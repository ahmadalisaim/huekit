import {installInvoiceSave} from './invoice-save.js'
import {tools} from '../tools/catalog.js'
import {init} from './shell.js'
import './workspace.css'
import {leaveDialog} from './leave.js'
import './leave.css'
import {pickers,fits,loadFilesInto,armDrop,monitorProgress,shortcut} from './desk-io.js'
import './desk-io.css'
import {resultTargets} from '../shared/workflow.js'

const byId=new Map(tools.map(t=>[t.path.split('/')[2],t]))
const slug=location.pathname.split('/')[2]
const embedded=window.parent!==window&&new URLSearchParams(location.search).get('desktop-pane')==='1'
if(embedded){
 document.documentElement.classList.add('hk-embedded')
 if(slug==='hue-pdf')document.documentElement.classList.add('hk-hue-editor')
 if(location.origin===parent.location.origin){
  if(slug==='invoice-generator'&&location.origin==='https://tauri.localhost')installInvoiceSave()
  const emit=(type,detail)=>parent.dispatchEvent(new CustomEvent(type,{detail:{source:window,...detail}}))
  document.addEventListener('keydown',e=>shortcut(e,action=>emit('hk-desktop-key',{action})))
  document.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(!a||a.hasAttribute('download'))return
   const u=new URL(a.href,location.href);if(u.origin!==location.origin)return
   if(u.pathname==='/'||u.pathname==='/index.html'){e.preventDefault();emit('hk-navigate',{id:''})}
  },true)
  const touched=()=>emit('hk-file-opened',{})
  document.addEventListener('change',e=>{if(e.target.matches?.('input[type=file]')&&e.target.files?.length)touched()},true)
  if(slug==='qr-code-generator')document.addEventListener('input',e=>{if(e.target.closest?.('#qr-form'))touched()},true)
  armDrop(document,files=>emit('hk-drop-files',{files}))
 }
}else if(byId.has(slug)){
 location.replace('/index.html#/tools/'+slug)
}else{
 const make=(tag,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;return n}
 const root=make('dialog','hk-launcher');root.setAttribute('aria-labelledby','hk-launcher-title')
 root.innerHTML='<header><div><small>HUEKIT DESKTOP</small><h2 id="hk-launcher-title">Switch tools</h2></div><button type="button" aria-label="Close tool switcher">Close</button></header><label>Find a tool<input type="search" placeholder="Search tools" autocomplete="off"></label><nav aria-label="Workspace tools"></nav><p>Ctrl+K · Switch tools &nbsp; Ctrl+O · Open files &nbsp; F6 · Move between navigation and tool</p>'
 document.body.append(root)
 const leave=leaveDialog(),input=root.querySelector('input'),list=root.querySelector('nav')
 const shell=init(open),dash=document.querySelector('.hk-dashboard'),host=make('div','hk-pane-host')
 host.className='hk-pane-host';host.hidden=true;const status=make('div','hk-pane-status');status.setAttribute('role','status');status.hidden=true;host.append(status);document.body.append(host)
 const meter=make('div','hk-job-meter');meter.id='hk-job-meter';meter.hidden=true;meter.innerHTML='<progress aria-label="Tool progress"></progress><span class="sr-only"></span>';document.querySelector('.hk-top').append(meter)
 const notice=make('div','hk-file-notice');notice.setAttribute('role','status');notice.hidden=true;document.body.append(notice)
 const notify=msg=>{notice.textContent=msg;notice.hidden=false;clearTimeout(notify.timeout);notify.timeout=setTimeout(()=>notice.hidden=true,4500)}
 const picker=make('input');picker.type='file';picker.multiple=true;picker.accept='.pdf,.jpg,.jpeg,.png,.webp';picker.hidden=true;document.body.append(picker)
 const choices=make('dialog','hk-open-files');choices.setAttribute('aria-labelledby','hk-drop-title');choices.innerHTML='<header><div><small>LOCAL FILES</small><h2 id="hk-drop-title">Open with</h2></div><button type="button">Cancel</button></header><p></p><nav aria-label="Compatible tools"></nav>';document.body.append(choices)
 choices.querySelector('button').onclick=()=>choices.close()
 let dropFiles=null;choices.addEventListener('close',()=>{dropFiles=null;choices.querySelector('p').textContent='';choices.querySelector('nav').replaceChildren()})
 let frame=null,active=null,hasFile=false,seq=0,staging=null,unwatch=()=>{}
 const path=id=>id?'#/tools/'+id:'#/'
 const index=()=>Number.isInteger(history.state?.hkNav)?history.state.hkNav:null
 let committed=index()??0,restoring=false,pending=null
 history.replaceState({...history.state,hkNav:committed},'')
 function render(){list.replaceChildren();const q=input.value.toLowerCase().trim();for(const [id,t] of byId){if(!(t.title+' '+t.keywords.join(' ')+' '+(t.badges||[]).join(' ')).toLowerCase().includes(q))continue;const a=make('a');a.href='#/tools/'+id;a.textContent=t.title;list.append(a)}if(!list.children.length)list.textContent='No matching tools'}
 function open(){if(root.open||leave.open||choices.open||staging)return;input.value='';render();root.showModal();input.focus()}
 root.querySelector('button').onclick=()=>root.close();root.onclick=e=>{if(e.target===root)root.close()};input.oninput=render;input.onkeydown=e=>{if(e.key==='ArrowDown'){e.preventDefault();list.querySelector('a')?.focus()}else if(e.key==='Enter')list.querySelector('a')?.click()}
 function keyboard(action){
  if(action==='switch'){if(root.open)root.close();else open();return}
  if(root.open||leave.open||choices.open||staging)return
  if(action==='open'){if(frame&&pickers[active]){
    const f=frame.contentDocument?.querySelector(pickers[active]);if(f&&!f.disabled){if(hasFile&&!f.multiple){picker.multiple=false;picker.accept=f.accept;picker.click()}else f.click()}else notify('Wait for the current operation to finish.')
   }else{picker.multiple=true;picker.accept='.pdf,.jpg,.jpeg,.png,.webp';picker.click()}}
  else if(action==='focus'){const rail=document.querySelector('.hk-rail');if(rail.contains(document.activeElement)){if(frame){frame.focus();frame.contentDocument?.querySelector('button:not(:disabled):not([hidden]),input:not([hidden]):not(:disabled)')?.focus()}else document.querySelector('#tool-search')?.focus()}else (rail.querySelector('[aria-current=page]')||rail.querySelector('a')).focus()}
 }
 window.addEventListener('hk-switch-tools',open);document.addEventListener('keydown',e=>shortcut(e,keyboard))
 window.addEventListener('hk-desktop-key',e=>{if(e.detail?.source===frame?.contentWindow)keyboard(e.detail.action)})
 function historyTo(id,back){if(back){committed=index()??committed;history.replaceState({...history.state,hkNav:committed},'')}
  else if(location.hash!==path(id))history.pushState({hkNav:++committed},'',path(id))}
 function navigate(id,fromHistory=false){
  if((id&&!byId.has(id))||restoring)return
  if(staging)staging.cancel()
  if(pending){
   // Escape closes the modal before its asynchronous close callback settles. A new
   // browser Back in that interval is a separate navigation, not the canceled one.
   if(fromHistory&&!leave.open){requestAnimationFrame(()=>{if(!restoring&&fromHash()!==active)navigate(fromHash(),true)});return}
   if(fromHistory)pending={id,fromHistory};return
  }
  const finish=(target,back)=>{if(root.open)root.close();historyTo(target,back);show(target)}
  if(id===active||!hasFile){finish(id,fromHistory);return}
  pending={id,fromHistory}
  leave.ask(byId.get(active).title,allowed=>{const target=pending;pending=null;if(allowed){finish(target.id,target.fromHistory);return}
   if(target.fromHistory&&location.hash!==path(active)){const current=index();if(current!==null&&current!==committed){restoring=true;history.go(committed-current)}else history.pushState({hkNav:++committed},'',path(active))}
  })
 }
 window.addEventListener('hk-navigate',e=>{if(e.detail?.source===frame?.contentWindow)navigate(e.detail.id)})
 window.addEventListener('hk-file-opened',e=>{if(active&&e.detail?.source===frame?.contentWindow)hasFile=true})
 document.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(!a)return;const h=a.getAttribute('href');if(h==='#/'||h?.startsWith('#/tools/')){e.preventDefault();navigate(h==='#/'?'':h.slice(8))}})
 function retire(f){if(!f)return;try{for(const v of f.contentDocument.querySelectorAll('video'))for(const track of v.srcObject?.getTracks?.()||[])track.stop()}catch{}f.remove()}
 function layout(id){active=id;const t=byId.get(id);shell.setActive(id);dash.hidden=Boolean(t);host.hidden=!t;document.title=t?t.title+' | HueKit Desktop':'HueKit Desktop';window.scrollTo(0,0)}
 function pane(id){const f=make('iframe');f.title=byId.get(id).title+' workspace';f.allow="camera 'self'; fullscreen 'self'";f.allowFullscreen=true;f.src='/tools/'+id+'/index.html?desktop-pane=1';return f}
 function ready(f,id){host.removeAttribute('aria-busy');status.hidden=true;f.style.visibility='visible';shell.syncTheme();shell.ready(id);unwatch=monitorProgress(f,id)}
 function show(id){if(active===id)return;const token=++seq;hasFile=false;unwatch();retire(frame);frame=null;layout(id);if(!byId.has(id))return
  const next=pane(id);frame=next;next.id='hk-tool-frame';host.setAttribute('aria-busy','true');status.textContent='Opening '+byId.get(id).title+'.';status.hidden=false
  next.addEventListener('load',()=>{if(seq===token)ready(next,id)},{once:true});next.style.visibility='hidden';host.append(next)
 }
 function stage(id,importer,complete){
  if(staging||!byId.has(id)||pending||leave.open){complete(false);return}
  const prev=frame,token=++seq,next=pane(id);next.className='hk-staged-pane';next.inert=true;next.setAttribute('aria-hidden','true')
  const box=make('div','hk-stage-info'),cancel=make('button');cancel.type='button';cancel.textContent='Cancel';box.setAttribute('role','status');box.append('Opening '+byId.get(id).title+'… ',cancel);document.body.append(box)
  let settled=false;const finish=ok=>{if(settled)return;settled=true;clearTimeout(deadline);box.remove();staging=null
   if(ok&&prev===frame&&token===seq){unwatch();if(prev)prev.removeAttribute('id');layout(id);historyTo(id,false);next.id='hk-tool-frame';next.className='';next.inert=false;next.removeAttribute('aria-hidden');frame=next;hasFile=true;retire(prev);ready(next,id);next.focus();complete(true)}
   else{retire(next);complete(false)}
  }
  staging={cancel:()=>finish(false)};cancel.onclick=staging.cancel;const deadline=setTimeout(()=>finish(false),85000)
  next.addEventListener('load',async()=>{try{if(settled||next.contentWindow.location.origin!==location.origin||next.contentWindow.location.pathname!=='/tools/'+id+'/index.html')return finish(false);finish(await importer(next))}catch{finish(false)}},{once:true})
  host.append(next)
 }
 window.addEventListener('hk-workflow-request',e=>{
  const d=e.detail;if(!d||!frame||d.source!==frame.contentWindow||d.sourceSlug!==active||!resultTargets(active,d.file).some(t=>t.slug===d.target)||Object.prototype.toString.call(d.file)!=='[object File]'||!d.file.size||d.file.size>100*1024*1024||typeof d.resolve!=='function')return
  e.preventDefault();const destination=d.target;stage(destination,async f=>typeof f.contentWindow.HueKitWorkflowReceive==='function'&&await f.contentWindow.HueKitWorkflowReceive(d.file),ok=>{try{d.resolve(ok)}catch{}if(!ok)notify('Your result is still available in the original tool.')})
 })
 function openFilesWith(id,files){
  if(!fits(id,files))return notify('These files do not match this tool.')
  if(active===id&&(!hasFile||frame?.contentDocument?.querySelector(pickers[id])?.multiple)){if(!loadFilesInto(frame,id,files))notify('Wait for this tool to finish before adding files.');return}
  const load=()=>stage(id,async f=>loadFilesInto(f,id,files),ok=>{if(!ok)notify('Could not open these files. Existing work was kept.')})
  if(active&&hasFile)leave.ask(byId.get(active).title,yes=>{if(yes)load()});else load()
 }
 function dropped(files){
  if(!files?.length||staging||leave.open||pending||root.open||choices.open)return
  if(files.length>100||files.some(f=>!f.size||f.size>100*1024*1024))return notify('Choose nonempty files, up to 100 MB each. Individual tools may have lower limits.')
  if(frame&&fits(active,files)){openFilesWith(active,files);return}
  const compatible=[...byId].filter(([k])=>fits(k,files));if(!compatible.length)return notify('No tool accepts this combination. Try PDFs, JPG, PNG or WebP images.')
  dropFiles=files;choices.querySelector('p').textContent=(files.length===1?files[0].name:files.length+' files')+' · Choose how to open '+(files.length===1?'it.':'them.')
  const nav=choices.querySelector('nav');nav.replaceChildren();for(const [id,t] of compatible){const b=make('button');b.type='button';b.textContent=t.title;b.onclick=()=>{const keep=dropFiles;choices.close();openFilesWith(id,keep)};nav.append(b)}choices.showModal();nav.querySelector('button')?.focus()
 }
 armDrop(document,dropped);window.addEventListener('hk-drop-files',e=>{if(e.detail?.source===frame?.contentWindow)dropped(e.detail.files)})
 picker.onchange=()=>{const fs=Array.from(picker.files);picker.value='';dropped(fs)}
 function fromHash(){const id=location.hash.match(/^#\/tools\/([a-z0-9-]+)$/)?.[1];return byId.has(id)?id:''}
 window.addEventListener('popstate',()=>{if(restoring){restoring=false;if(fromHash()===active)return}navigate(fromHash(),true)})
 show(fromHash())
}
