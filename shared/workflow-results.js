import {resultTargets,openResultIn} from './workflow.js'
import './workflow-results.css'

const NS='http://www.w3.org/2000/svg'
const TOOL_META={
  'pdf-editor':{icon:'M5 3h10l4 4v5M5 3v18h7m3-18v5h5m-6 10 5-6 3 3-6 6-4 1z',hint:'Edit text, notes & sign'},
  'merge-pdf-images':{icon:'M5 3v4c0 3 1 4 4 6l3 2m7-12v4c0 3-1 4-4 6l-3 2m0 0v6m-4-4 4 4 4-4',hint:'Combine into one PDF'},
  'reduce-pdf-size':{icon:'M3 3l6 6m-5 0h5V4m12 17-6-6m0 5v-5h5',hint:'Shrink file size'},
  'protect-pdf':{icon:'M6 10h12v10H6zm2 0V7a4 4 0 0 1 8 0v3m-4 4v3',hint:'Add opening password'},
  'unlock-pdf':{icon:'M6 10h12v10H6zm2 0V7a4 4 0 0 1 7.6-1.7M12 14v3',hint:'Remove opening password'},
  'split-pdf':{icon:'M12 21v-6c0-4-4-5-7-8L3 5m0 5V5h5m4 10c0-4 4-5 7-8l2-2m-5 0h5v5',hint:'Extract or divide pages'},
  'pdf-converter':{icon:'M3 7h15m-4-4 4 4-4 4m7 6H6m4-4-4 4 4 4',hint:'Word, Excel, PNG…'},
  'hue-pdf':{icon:'M4 20h6l9-10-6-5L4 15v5zm7-13 6 5M3 22h18',hint:'Recolor PDF pages'},
  'document-scanner':{icon:'M3 8V4h5m8 0h5v4M3 16v4h5m8 0h5v-4M7 9h10M7 12h10M7 15h7',hint:'Straighten & scan'},
  'image-toolkit':{icon:'M3 4h18v16H3zM4 17l5-5 4 4 3-3 5 5M14 9a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0',hint:'Resize, crop & convert'},
  'background-remover':{icon:'M4 17 15 5l5 5-9 10H7zm6-6 5 5m-3 4h9',hint:'Cut out subject'},
  'passport-photo-maker':{icon:'M4 4h16v16H4zM12 11a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2zm-4.5 6.5c.8-2.2 2.4-3.3 4.5-3.3s3.7 1.1 4.5 3.3',hint:'ID crop & print sheet'},
}
const LOCK_PATH='M5 11h14v10H5zM8 11V7a4 4 0 1 1 8 0v4'
const SHARE_PATH='M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'
const MEMORY_HINT='Stays in memory — no download needed'

function svgIcon(d,cls='hk-tool-ico'){
  const svg=document.createElementNS(NS,'svg'),path=document.createElementNS(NS,'path')
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('class',cls)
  path.setAttribute('d',d);svg.append(path);return svg
}

// A manual action on a finished artifact. The source retains its output until
// the receiving tool accepts it. Never start conversion, transfer or download
// on mount/refresh. For a lazy export, specify the MIME and an enabled getter.
export function mountResultActions(container,{source,file,status=()=>{},busy=()=>{},mime,enabled=()=>true,layout='compact',maxPills=4,title='Open in another tool'}){
  const isShelf=layout==='shelf'
  const wrapper=document.createElement(isShelf?'div':'span')
  wrapper.className=isShelf?'hk-result-actions hk-result-shelf':'hk-result-actions'
  const trigger=document.createElement('button')
  trigger.type='button';trigger.className='hk-open-result'
  trigger.setAttribute('aria-label','Open in another tool');trigger.setAttribute('aria-haspopup','dialog')
  let pillRow=null
  if(isShelf){
    const head=document.createElement('div');head.className='hk-shelf-head'
    const heading=document.createElement('span');heading.className='hk-shelf-title';heading.textContent=title
    const hint=document.createElement('span');hint.className='hk-shelf-hint'
    hint.append(svgIcon(LOCK_PATH,'hk-lock-ico'),MEMORY_HINT)
    head.append(heading,hint)
    pillRow=document.createElement('div');pillRow.className='hk-shelf-pills'
    trigger.classList.add('hk-shelf-more')
    wrapper.append(head,pillRow)
  }else{
    trigger.append(svgIcon(SHARE_PATH,'hk-tool-ico'),'Open in another tool')
    wrapper.append(trigger)
  }
  wrapper.hidden=true;container.append(wrapper)
  let current=[], generation=0, working=false, destroyed=false, chooser=null
  const report=msg=>{try{status(msg)}catch{}}
  const available=artifact=>!destroyed&&enabled()&&artifact?resultTargets(source,artifact):[]
  function renderShelf(targets){
    if(!pillRow)return
    pillRow.replaceChildren()
    const shown=targets.slice(0,maxPills)
    for(const t of shown){
      const pill=document.createElement('button')
      pill.type='button';pill.className='hk-result-pill';pill.disabled=working
      const meta=TOOL_META[t.slug]
      if(meta)pill.append(svgIcon(meta.icon))
      pill.append(document.createTextNode(t.label))
      pill.onclick=()=>void launch(t)
      pillRow.append(pill)
    }
    const extra=targets.length-shown.length
    trigger.textContent=extra>0?'+'+extra+' more':'All tools'
    trigger.disabled=working||!targets.length
    pillRow.append(trigger)
  }
  const update=targets=>{
    current=targets
    wrapper.hidden=!targets.length
    trigger.disabled=working||!targets.length
    if(isShelf)renderShelf(targets)
  }
  function refresh(){
    const g=++generation
    if(destroyed)return
    if(working){trigger.disabled=true;if(pillRow)for(const b of pillRow.children)b.disabled=true;return}
    try{
      if(!enabled())return update([])
      if(mime)return update(available({type:mime,size:1}))
      const candidate=file()
      if(candidate&&typeof candidate.then==='function'){
        update([])
        Promise.resolve(candidate).then(f=>{if(g===generation&&!working)update(available(f))},()=>{if(g===generation&&!working)update([])})
      }else update(available(candidate))
    }catch{update([])}
  }
  async function launch(target){
    if(working||destroyed||!enabled())return
    closeChooser();working=true;trigger.disabled=true
    if(pillRow)for(const b of pillRow.children)b.disabled=true
    try{
      busy(true)
      const artifact=await file()
      if(!artifact||!resultTargets(source,artifact).some(t=>t.slug===target.slug))throw Error('This result cannot be opened in '+target.label+'. Choose a compatible output or a smaller file.')
      report('Opening '+target.label+'.')
      const accepted=await openResultIn(source,target.slug,artifact)
      report(accepted?'Opened in '+target.label+'.':'Opening canceled. Your result is still here.')
    }catch(e){report(e?.message||'Could not open this result. Your file is still here.')}
    finally{working=false;try{busy(false)}catch{}refresh()}
  }
  function closeChooser(){
    if(!chooser)return
    const dlg=chooser;chooser=null
    if(dlg.open)dlg.close()
    dlg.remove()
  }
  trigger.onclick=()=>{
    if(working||destroyed||!current.length||chooser)return
    const dlg=chooser=document.createElement('dialog'),heading=document.createElement('h2'),description=document.createElement('p'),list=document.createElement('div'),cancel=document.createElement('button')
    dlg.className='hk-result-chooser';dlg.setAttribute('aria-label','Open in another tool')
    heading.textContent='Open in another tool'
    description.className='hk-chooser-hint'
    description.append(svgIcon(LOCK_PATH,'hk-lock-ico'),MEMORY_HINT)
    list.className='hk-result-choices'
    for(const t of current){
      const option=document.createElement('button')
      option.type='button';option.setAttribute('aria-label',t.label)
      const meta=TOOL_META[t.slug]
      if(meta)option.append(svgIcon(meta.icon))
      const label=document.createElement('span');label.className='hk-choice-label';label.textContent=t.label
      option.append(label)
      if(meta?.hint){const sub=document.createElement('span');sub.className='hk-choice-hint';sub.textContent=meta.hint;option.append(sub)}
      option.onclick=()=>void launch(t);list.append(option)
    }
    cancel.type='button';cancel.className='hk-result-cancel';cancel.textContent='Cancel';cancel.onclick=closeChooser
    dlg.append(heading,description,list,cancel)
    dlg.addEventListener('close',()=>{if(chooser===dlg){chooser=null;dlg.remove()}if(trigger.isConnected)trigger.focus()},{once:true})
    document.body.append(dlg);dlg.showModal();list.firstElementChild?.focus()
  }
  function destroy(){destroyed=true;generation++;closeChooser();wrapper.remove()}
  refresh()
  return {refresh,destroy}
}
