import {resultTargets,openResultIn} from './workflow.js'
import './workflow-results.css'

// A manual action on a finished artifact. The source retains its output until
// the receiving tool accepts it. Never start conversion, transfer or download
// on mount/refresh. For a lazy export, specify the MIME and an enabled getter.
export function mountResultActions(container,{source,file,status=()=>{},busy=()=>{},mime,enabled=()=>true}){
  const wrapper=document.createElement('span'), trigger=document.createElement('button')
  wrapper.className='hk-result-actions';trigger.type='button';trigger.className='hk-open-result'
  trigger.textContent='Open with another tool';trigger.setAttribute('aria-label','Open with another tool');trigger.setAttribute('aria-haspopup','dialog')
  wrapper.append(trigger);wrapper.hidden=true;container.append(wrapper)
  let current=[], generation=0, working=false, destroyed=false, chooser=null
  const report=msg=>{try{status(msg)}catch{}}
  const available=artifact=>!destroyed&&enabled()&&artifact?resultTargets(source,artifact):[]
  const update=targets=>{current=targets;wrapper.hidden=!targets.length;trigger.disabled=working||!targets.length}
  function refresh(){
    const g=++generation
    if(destroyed)return
    if(working){trigger.disabled=true;return}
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
    dlg.className='hk-result-chooser';dlg.setAttribute('aria-label','Open with another tool')
    heading.textContent='Open with another tool'
    description.textContent='Continue with this file locally, no download needed.'
    list.className='hk-result-choices'
    for(const t of current){
      const option=document.createElement('button')
      option.type='button';option.textContent=t.label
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
