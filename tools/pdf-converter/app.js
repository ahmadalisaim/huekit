import {registerWorkflowReceiver} from '../../shared/workflow.js'
import {convertFile} from './convert.js'
import {formats} from './format-hints.js'
import {converterPreview} from './preview.js'
import {zipSync,unzipSync} from 'fflate'
const $=id=>document.getElementById(id)
const say=s=>{$('status').textContent=s}
const fmt=()=>document.querySelector('[name="fmt"]:checked').value
const MB=1024*1024
let queue=[],outputs=[],archiveURL=null,job=null,busy=false,selected=null
const preview=converterPreview()
const outputFor=q=>outputs.find(o=>o.q===q)
const setText=(id,text)=>{$(id).textContent=text}
function closeMenus(){for(const el of document.querySelectorAll('[popover]:popover-open'))el.hidePopover()}
let copyTextTimer
function updatePreview(viewReady=false){
  if(!queue.includes(selected))selected=queue[0]||null
  const o=outputFor(selected)
  document.getElementById('add-files').setAttribute('aria-disabled',String(busy))
  document.body.dataset.state=!queue.length?'empty':o?'result':'loaded'
  preview.select(selected,o,viewReady)
  document.getElementById('files-toggle').firstChild.textContent='Files ('+queue.length+')'
  $('run').hidden=!!o&&!busy
  $('copy-text').hidden=!(o&&o.ext==='txt'&&!busy)
  setText('result-meta',o?o.name+' · '+sizeLabel(o.blob.size):'')
  $('result-meta').hidden=!o
}
const COPY_TXT_SVG='<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'
const CHECK_TXT_SVG='<path d="M20 6 9 17l-5-5"/>'
$('copy-text').onclick=async()=>{
  const o=outputFor(selected)
  if(!o||o.ext!=='txt')return
  if(!navigator.clipboard?.writeText){$('status').classList.remove('sr-only');say('Copying text is not supported in this browser. Use Download instead.');return}
  try{
    const text=await o.blob.text()
    await navigator.clipboard.writeText(text)
    $('status').classList.remove('sr-only')
    say('Converted text copied to clipboard.')
    clearTimeout(copyTextTimer)
    $('copy-text').querySelector('.copy-ico').innerHTML=CHECK_TXT_SVG
    $('copy-text').querySelector('span').textContent='Copied text!'
    copyTextTimer=setTimeout(()=>{$('copy-text').querySelector('.copy-ico').innerHTML=COPY_TXT_SVG;$('copy-text').querySelector('span').textContent='Copy text'},1800)
  }catch{$('status').classList.remove('sr-only');say('Could not copy text to clipboard. Use Download instead.')}
}
const sizeLabel=n=>n<1024?n.toLocaleString()+' bytes':n<MB?(n/1024).toFixed(1)+' KB':(n/MB).toFixed(1)+' MB'
const tick=()=>new Promise(r=>setTimeout(r,0))
function clearResults(){
  for(const o of outputs)URL.revokeObjectURL(o.url)
  if(archiveURL)URL.revokeObjectURL(archiveURL)
  outputs=[];archiveURL=null;preview.clear()
  $('all').hidden=true;$('all').removeAttribute('href');$('status').classList.remove('sr-only')
  for(const q of queue){q.state='Queued';q.error=''}
}
function renderQueue(){
  const list=$('files'),frag=document.createDocumentFragment()
  function btn(label,cls,action){const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;b.onclick=action;return b}
  for(const q of queue){
    const row=document.createElement('li'),o=outputFor(q)
    const pick=view=>{selected=q;closeMenus();renderQueue();updatePreview(view);$('files-toggle').focus()}
    const name=btn(q.file.name,'file-select',()=>pick('file'))
    name.title=q.file.name;name.setAttribute('aria-current',String(q===selected));name.setAttribute('aria-label','View '+q.file.name)
    const state=document.createElement('small');state.className='state';state.textContent=q.state
    row.dataset.status=q.error?'failed':o?'ready':q.state.toLowerCase();row.append(name,state)
    if(q.error||o?.warning){const note=document.createElement('small');note.className='file-note';note.textContent=q.error||o.warning;row.append(note)}
    if(o){
      const view=btn('View','result-view',()=>pick(true));view.setAttribute('aria-label','View converted '+o.name)
      const download=document.createElement('a');download.className='download-link';download.href=o.url;download.download=o.name;download.textContent='Download';download.setAttribute('aria-label','Download '+o.name)
      row.append(view,download)
    }
    const remove=btn('×','file-remove',()=>{clearResults();queue=queue.filter(x=>x!==q);refresh();say('File removed.');if(!queue.length)closeMenus();else $('files-toggle').focus()})
    remove.disabled=busy;remove.title='Remove '+q.file.name;remove.setAttribute('aria-label',remove.title);row.append(remove);frag.append(row)
  }
  list.replaceChildren(frag)
}
function refresh(){
  if(!queue.includes(selected))selected=queue[0]||null
  renderQueue();updatePreview();$('files').hidden=!queue.length
  const f=fmt(),isWord=f==='docx',appearance=isWord&&document.querySelector('[name=word-mode]:checked').value==='appearance'
  setText('file-info',queue.length===1?'1 PDF · '+sizeLabel(queue[0].file.size):queue.length+' PDFs · '+sizeLabel(queue.reduce((n,q)=>n+q.file.size,0)))
  $('word-settings').hidden=!isWord;$('word-settings').disabled=busy||!isWord
  const useText=['docx','xlsx','txt'].includes(f)&&!appearance
  $('ocr-option').hidden=!useText;$('ocr').disabled=busy||!useText;$('range-settings').disabled=busy
  setText('hint',appearance?'Places a picture of each PDF page into Word. The text is not editable.':formats[f][1])
  $('recommendation').parentElement.hidden=!isWord
  setText('format-name',f==='txt'?'Text':formats[f][0]);setText('format-icon',({docx:'W',xlsx:'X',pptx:'P',txt:'T',jpg:'J',png:'P'})[f]);$('format-icon').dataset.format=f
  setText('settings-summary',[isWord?(appearance?'Page appearance':'Editable layout'):'', $('range').value.trim()?'Pages '+$('range').value.trim():'All pages',useText&&$('ocr').checked?'English OCR':''].filter(Boolean).join(' · '))
  setText('run',busy?'Converting…':queue.length>1?'Convert '+queue.length+' PDFs':'Convert PDF')
  $('run').setAttribute('aria-busy',String(busy));$('run').disabled=!queue.length||busy
  $('file').disabled=busy;$('formats').disabled=busy;$('cancel').hidden=!busy
}
function addFiles(added){
  if(!added.length||busy)return
  let size=queue.reduce((n,q)=>n+q.file.size,0),skipped=[],accepted=[]
  for(const file of added){
    const reason=!file.size?'empty file':file.size>50*MB?'over 50 MB':queue.length+accepted.length>=20?'20-file limit':size+file.size>100*MB?'100 MB batch limit':null
    if(reason){skipped.push(file.name+' ('+reason+')');continue}
    size+=file.size;accepted.push({file,state:'Queued'})
  }
  if(accepted.length){clearResults();queue.push(...accepted);closeMenus()}
  refresh();$('status').classList.remove('sr-only')
  say(skipped.length?'Not added: '+skipped.slice(0,3).join('; ')+(skipped.length>3?' and '+(skipped.length-3)+' more.':'.'):'Ready to convert.')
}
$('file').onchange=()=>{const files=Array.from($('file').files);$('file').value='';addFiles(files)}
const drop=$('drop-zone')
for(const event of ['dragenter','dragover'])drop.addEventListener(event,e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();drop.classList.add('drag-over')}})
drop.addEventListener('dragleave',()=>drop.classList.remove('drag-over'))
drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('drag-over');addFiles(Array.from(e.dataTransfer.files))})
$('range').oninput=$('ocr').onchange=$('word-settings').onchange=$('formats').onchange=e=>{if(e.target.name==='fmt')closeMenus();clearResults();refresh();say(queue.length?'Ready to convert.':'Choose a PDF to start.')}

$('cancel').onclick=()=>{if(job){job.cancelled=true;job.abort?.();job.task?.destroy().catch(()=>{});say('Stopping conversion…')}}
function safeStem(filename){return (filename.replace(/\.pdf$/i,'').normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').trim().replace(/^[. ]+|[. ]+$/g,'')||'document').slice(0,90)}
function uniqueStem(name,used){let base=name,k=1;while(used.has(base.toLowerCase()))base=name+' ('+(++k)+')';used.add(base.toLowerCase());return base}
function addResult(o){o.url=URL.createObjectURL(o.blob);outputs.push(o);updatePreview()}
async function prepareArchive(j){
  if(outputs.length<2)return ''
  if(outputs.reduce((n,o)=>n+o.blob.size,0)>24*MB)return 'Download files individually; this batch is too large for a combined ZIP.'
  const entries=Object.create(null)
  for(const o of outputs){
    await tick();if(j.cancelled)return ''
    const bytes=new Uint8Array(await o.blob.arrayBuffer())
    if(o.ext==='zip'){
      // Reopen only our own stored page-image ZIP, never a user-supplied archive.
      for(const [name,data] of Object.entries(unzipSync(bytes)))entries['pages/'+String(outputs.indexOf(o)+1).padStart(2,'0')+'-'+o.base+'/'+name]=data
    }else entries[o.name]=bytes
  }
  if(j.cancelled)return ''
  archiveURL=URL.createObjectURL(new Blob([zipSync(entries,{level:0})],{type:'application/zip'}))
  $('all').href=archiveURL;$('all').download='converted-'+fmt()+'.zip';$('all').hidden=false;return ''
}
$('run').onclick=async()=>{
  if(!queue.length||busy)return
  clearResults();busy=true;refresh();const j=job={cancelled:false,task:null,pages:0,wordMode:document.querySelector('[name=word-mode]:checked').value,range:$('range').value,ocr:!$('ocr-option').hidden&&$('ocr').checked},format=fmt(),used=new Set()
  j.stopped=new Promise(resolve=>{j.abort=resolve});let failed=0,sum=0,firstError='',zipNote=''
  try{
    for(let i=0;i<queue.length;i++){
      const q=queue[i];if(j.cancelled)break
      q.state='Converting';renderQueue();const base=uniqueStem(safeStem(q.file.name),used)
      const progress=s=>say((queue.length>1?'File '+(i+1)+' of '+queue.length+': ':'')+s)
      try{
        const o=await convertFile(q.file,format,base,j,progress)
        if(j.cancelled)break
        if(sum+o.blob.size>64*MB)throw Error('Batch results exceed 64 MB. Convert this file in a new batch.')
        sum+=o.blob.size;o.q=q;o.name=base+(o.ext==='zip'?'-'+format:'')+'.'+o.ext;addResult(o);q.state=o.warning?'Ready with notes':'Ready'
      }catch(e){if(j.cancelled)break;const detail=e.name==='PasswordException'?'This PDF is password-protected. Use an unprotected original.':'Could not convert: '+e.message;q.state='Failed';q.error=detail;failed++;firstError||=detail}
      renderQueue()
    }
    if(!j.cancelled){
      try{zipNote=await prepareArchive(j)}catch{zipNote='The combined ZIP could not be prepared. Individual downloads are still available.'}
    }
    if(j.cancelled){for(const q of queue)if(q.state==='Queued'||q.state==='Converting')q.state='Stopped';say('Stopped. '+outputs.length+' file(s) ready.')}
    else if(queue.length===1){
      $('status').classList.toggle('sr-only',outputs.length>0&&!outputs[0].warning);say(outputs[0]?outputs[0].name+' is ready to download.'+(outputs[0].warning?' '+outputs[0].warning:''):firstError)
    }else say(outputs.length+' of '+queue.length+' files ready.'+(failed?' '+failed+' could not be converted.':'')+(outputs.some(o=>o.warning)?' Some files have layout notes; open Files to review.':'')+(zipNote?' '+zipNote:''))
  }finally{try{await j.ocrSession?.close()}catch{}busy=false;job=null;refresh()}
}
// The batch picker lives outside the upload screen; make its label operable
// from the keyboard too, even when the upload screen is no longer visible.
const addTrigger=$('add-files')
addTrigger.tabIndex=0
addTrigger.setAttribute('role','button')
addTrigger.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!busy)$('file').click()}}
for(const menu of document.querySelectorAll('[popover]')){
  const trigger=document.querySelector('[popovertarget="'+menu.id+'"]:not([popovertargetaction])')
  if(!trigger)continue
  trigger.setAttribute('aria-expanded','false')
  menu.addEventListener('toggle',()=>trigger.setAttribute('aria-expanded',String(menu.matches(':popover-open'))))
}

window.addEventListener('pagehide',e=>{if(!e.persisted)clearResults()});refresh();say('Choose a PDF to start.')
registerWorkflowReceiver('pdf-converter',()=>!queue.length&&!busy,async file=>{addFiles([file]);return queue.some(q=>q.file===file)})
