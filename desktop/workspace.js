import {tools} from '../tools/catalog.js'
import {init} from './shell.js'
import './workspace.css'
import {leaveDialog} from './leave.js'
import './leave.css'

const byId=new Map(tools.map(t=>[t.path.split('/')[2],t]))
const slug=location.pathname.split('/')[2]
const embedded=window.parent!==window&&new URLSearchParams(location.search).get('desktop-pane')==='1'
if(embedded){
  document.documentElement.classList.add('hk-embedded')
  if(slug==='hue-pdf')document.documentElement.classList.add('hk-hue-editor')
  // Only accept the bundled root as the owner. Never send document content.
  if(location.origin===parent.location.origin){
    document.addEventListener('keydown',e=>{if(e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='k'){e.preventDefault();parent.dispatchEvent(new Event('hk-switch-tools'))}})
    document.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(!a||a.hasAttribute('download'))return
      const u=new URL(a.href,location.href);if(u.origin!==location.origin)return
      if(u.pathname==='/'||u.pathname==='/index.html'){e.preventDefault();parent.dispatchEvent(new CustomEvent('hk-navigate',{detail:''}))}
    },true)
    const touched=()=>parent.dispatchEvent(new Event('hk-file-opened'))
    document.addEventListener('change',e=>{if(e.target.matches?.('input[type=file]')&&e.target.files?.length)touched()},true)
    if(slug==='qr-code-generator')document.addEventListener('input',e=>{if(e.target.closest?.('#qr-form'))touched()},true)
    document.addEventListener('drop',e=>{if(e.dataTransfer?.files?.length)touched()},true)
  }
}else if(byId.has(slug)){
  location.replace('/index.html#/tools/'+slug)
}else{
  const root=document.createElement('dialog');root.className='hk-launcher';root.setAttribute('aria-labelledby','hk-launcher-title')
  root.innerHTML='<header><div><small>HUEKIT DESKTOP</small><h2 id="hk-launcher-title">Switch tools</h2></div><button type="button" aria-label="Close tool switcher">Close</button></header><label>Find a tool<input type="search" placeholder="Search tools" autocomplete="off"></label><nav aria-label="Workspace tools"></nav><p>Export your work before leaving a tool.</p>'
  document.body.append(root)
  const leave=leaveDialog()
  const input=root.querySelector('input'), list=root.querySelector('nav')
  function render(){list.replaceChildren();const q=input.value.toLowerCase().trim();for(const [id,t] of byId){if(!(t.title+' '+t.keywords.join(' ')).toLowerCase().includes(q))continue;const a=document.createElement('a');a.href='#/tools/'+id;a.textContent=t.title;list.append(a)}if(!list.children.length)list.textContent='No matching tools'}
  function open(){if(root.open||leave.open)return;input.value='';render();root.showModal();input.focus()}
  root.querySelector('button').onclick=()=>root.close();root.onclick=e=>{if(e.target===root)root.close()};input.oninput=render;input.onkeydown=e=>{if(e.key==='ArrowDown'){e.preventDefault();list.querySelector('a')?.focus()}else if(e.key==='Enter')list.querySelector('a')?.click()}
  window.addEventListener('hk-switch-tools',open)
  document.addEventListener('keydown',e=>{if(e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='k'){e.preventDefault();if(!leave.open){if(root.open)root.close();else open()}}})
  const shell=init(open),dash=document.querySelector('.hk-dashboard'),host=document.createElement('div')
  host.className='hk-pane-host';host.hidden=true;const status=document.createElement('div');status.className='hk-pane-status';status.setAttribute('role','status');status.hidden=true;host.append(status);document.body.append(host)
  let frame=null,active=null,hasFile=false,seq=0
  const path=id=>id?'#/tools/'+id:'#/'
  // Keep history entries so a cancelled Back can return to the exact original
  // entry without dropping the Forward stack or reloading the document.
  const index=()=>Number.isInteger(history.state?.hkNav)?history.state.hkNav:null
  let committed=index()??0, restoring=false, pending=null
  history.replaceState({...history.state,hkNav:committed},'')
  function navigate(id,fromHistory=false){
    if((id&&!byId.has(id))||restoring)return
    if(pending){
      // A second browser Back/Forward can arrive while a choice is pending.
      if(fromHistory)pending={id,fromHistory}
      return
    }
    const finish=(target,back)=>{
      if(root.open)root.close()
      if(back){committed=index()??committed;history.replaceState({...history.state,hkNav:committed},'')}
      else if(location.hash!==path(target))history.pushState({hkNav:++committed},'',path(target))
      show(target)
    }
    if(id===active||!hasFile){finish(id,fromHistory);return}
    pending={id,fromHistory}
    leave.ask(byId.get(active).title,allowed=>{
      const target=pending;pending=null
      if(allowed){finish(target.id,target.fromHistory);return}
      if(target.fromHistory&&location.hash!==path(active)){
        const current=index()
        if(current!==null&&current!==committed){restoring=true;history.go(committed-current)}
        else history.pushState({hkNav:++committed},'',path(active))
      }
    })
  }
  window.addEventListener('hk-navigate',e=>navigate(e.detail))
  window.addEventListener('hk-file-opened',()=>{if(active)hasFile=true})
  document.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(!a)return;const h=a.getAttribute('href');if(h==='#/'||h?.startsWith('#/tools/')){e.preventDefault();navigate(h==='#/'?'':h.slice(8))}})
  function stop(){if(!frame)return;try{for(const video of frame.contentDocument.querySelectorAll('video'))for(const track of video.srcObject?.getTracks?.()||[])track.stop()}catch{}frame.remove();frame=null}
  function show(id){if(active===id)return;const token=++seq;hasFile=false;stop();active=id;const t=byId.get(id);shell.setActive(id);dash.hidden=Boolean(t);host.hidden=!t;document.title=t?t.title+' | HueKit Desktop':'HueKit Desktop';if(!t){window.scrollTo(0,0);return}
    const next=document.createElement('iframe');frame=next;next.id='hk-tool-frame';next.title=t.title+' workspace';next.allow="camera 'self'; fullscreen 'self'";next.allowFullscreen=true
    host.setAttribute('aria-busy','true');status.textContent='Opening '+t.title+'…';status.hidden=false
    next.addEventListener('load',()=>{if(seq!==token)return;host.removeAttribute('aria-busy');status.hidden=true;next.style.visibility='visible';shell.syncTheme();shell.ready()},{once:true})
    next.style.visibility='hidden';next.src='/tools/'+id+'/index.html?desktop-pane=1';host.append(next);window.scrollTo(0,0)
  }
  function fromHash(){const id=location.hash.match(/^#\/tools\/([a-z0-9-]+)$/)?.[1];return byId.has(id)?id:''}
  window.addEventListener('popstate',()=>{if(restoring){restoring=false;if(fromHash()===active)return}navigate(fromHash(),true)})
  show(fromHash())
}
