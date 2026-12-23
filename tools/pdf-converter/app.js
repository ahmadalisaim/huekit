import {convertFile} from './convert.js'
import {formats} from './format-hints.js'
import {zipSync,unzipSync} from 'fflate'
const $=id=>document.getElementById(id)
const say=s=>{$('status').textContent=s}
const fmt=()=>document.querySelector('[name="fmt"]:checked').value
const MB=1024*1024
let queue=[],outputs=[],archiveURL=null,job=null,busy=false
const sizeLabel=n=>n<1024?n.toLocaleString()+' bytes':n<MB?(n/1024).toFixed(1)+' KB':(n/MB).toFixed(1)+' MB'
const tick=()=>new Promise(r=>setTimeout(r,0))
function clearResults(){
  for(const o of outputs)URL.revokeObjectURL(o.url)
  if(archiveURL)URL.revokeObjectURL(archiveURL)
  outputs=[];archiveURL=null;$('result-list').replaceChildren();$('result').hidden=true
  $('all').hidden=true;$('all').removeAttribute('href');$('status').classList.remove('sr-only')
  for(const q of queue)q.state='Queued'
}
function renderQueue(){
  $('files').replaceChildren()
  queue.forEach((q,i)=>{
    const row=document.createElement('li'),name=document.createElement('span'),state=document.createElement('small'),remove=document.createElement('button')
    name.textContent=q.file.name;name.title=q.file.name;state.className='state';state.textContent=q.state
    if(queue.length===1&&q.state==='Queued')state.hidden=true
    remove.type='button';remove.textContent='Remove';remove.disabled=busy;remove.setAttribute('aria-label','Remove '+q.file.name)
    remove.onclick=()=>{clearResults();queue.splice(i,1);refresh();say('File removed.')}
    row.append(name,state,remove);$('files').append(row)
  })
}
function refresh(){
  renderQueue();$('files').hidden=!queue.length
  $('picker-name').textContent=queue.length?'Add PDFs':'Choose PDFs'
  $('file-info').textContent=queue.length?queue.length+' PDF'+(queue.length===1?'':'s')+' selected. Choose a format below.':'Choose one PDF or a batch. Files stay on this device.'
  const isWord=fmt()==='docx';$('word-settings').hidden=!isWord;$('word-settings').disabled=busy||!isWord
  $('hint').textContent=isWord&&document.querySelector('[name=word-mode]:checked').value==='appearance'?'Places a picture of each PDF page into Word, including graphics and scans. The text is not editable.':formats[fmt()][1]
  $('run').textContent=busy?'Converting\u2026':queue.length>1?'Convert '+queue.length+' PDFs':'Convert PDF'
  $('run').setAttribute('aria-busy',String(busy));$('run').disabled=!queue.length||busy
  $('file').disabled=busy;$('formats').disabled=busy;$('cancel').hidden=!busy
}
$('file').onchange=()=>{
  const added=Array.from($('file').files);$('file').value='';if(!added.length)return
  let size=queue.reduce((n,q)=>n+q.file.size,0),skipped=[],accepted=[]
  for(const file of added){
    let reason=!file.size?'empty file':file.size>50*MB?'over 50 MB':queue.length+accepted.length>=20?'20-file limit':size+file.size>100*MB?'100 MB batch limit':null
    if(reason){skipped.push(file.name+' ('+reason+')');continue}
    size+=file.size;accepted.push({file,state:'Queued'})
  }
  if(accepted.length){clearResults();queue.push(...accepted)}
  refresh();$('status').classList.remove('sr-only')
  say(skipped.length?'Not added: '+skipped.slice(0,3).join('; ')+(skipped.length>3?' and '+(skipped.length-3)+' more.':'.'): 'Ready to convert.')
}
$('word-settings').onchange=$('formats').onchange=()=>{clearResults();refresh();say(queue.length?'Ready to convert.':'Choose a PDF to start.')}
$('cancel').onclick=()=>{if(job){job.cancelled=true;job.task?.destroy().catch(()=>{});say('Stopping conversion…')}}
function safeStem(filename){return (filename.replace(/\.pdf$/i,'').normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').trim().replace(/^[. ]+|[. ]+$/g,'')||'document').slice(0,90)}
function uniqueStem(name,used){let base=name,k=1;while(used.has(base.toLowerCase()))base=name+' ('+(++k)+')';used.add(base.toLowerCase());return base}
function addResult(o){
  o.url=URL.createObjectURL(o.blob);const first=!outputs.length;outputs.push(o)
  const row=$('result-template').content.firstElementChild.cloneNode(true),link=row.querySelector('a'),name=row.querySelector('strong'),size=row.querySelector('small')
  if(first){name.id='out-name';size.id='out-size';link.id='download'}
  name.textContent=o.name;size.textContent=sizeLabel(o.blob.size);size.title=o.blob.size.toLocaleString()+' bytes'
  link.href=o.url;link.download=o.name;link.setAttribute('aria-label','Download '+o.name)
  if(o.warning){const hint=document.createElement('small');hint.textContent=o.warning;name.parentNode.append(hint)}
  $('result-list').append(row);$('result').hidden=false
}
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
  clearResults();busy=true;refresh();const j=job={cancelled:false,task:null,pages:0,wordMode:document.querySelector('[name=word-mode]:checked').value},format=fmt(),used=new Set()
  let failed=0,sum=0,firstError='',zipNote=''
  try{
    for(let i=0;i<queue.length;i++){
      const q=queue[i];if(j.cancelled)break
      q.state='Converting';renderQueue();const base=uniqueStem(safeStem(q.file.name),used)
      const progress=s=>say((queue.length>1?'File '+(i+1)+' of '+queue.length+': ':'')+s)
      try{
        const o=await convertFile(q.file,format,base,j,progress)
        if(j.cancelled)break
        if(sum+o.blob.size>64*MB)throw Error('Batch results exceed 64 MB. Convert this file in a new batch.')
        sum+=o.blob.size;o.name=base+(o.ext==='zip'?'-'+format:'')+'.'+o.ext;addResult(o);q.state='Ready'
      }catch(e){if(j.cancelled)break;const detail=e.name==='PasswordException'?'This PDF is password-protected. Use an unprotected original.':'Could not convert: '+e.message;q.state=queue.length===1?'Failed':detail;failed++;firstError||=detail}
      renderQueue()
    }
    if(!j.cancelled){
      try{zipNote=await prepareArchive(j)}catch{zipNote='The combined ZIP could not be prepared. Individual downloads are still available.'}
    }
    if(j.cancelled){for(const q of queue)if(q.state==='Queued'||q.state==='Converting')q.state='Stopped';say('Stopped. '+outputs.length+' file(s) ready.')}
    else if(queue.length===1){
      $('status').classList.toggle('sr-only',outputs.length>0);say(outputs[0]?outputs[0].name+' is ready to download.':firstError)
    }else say(outputs.length+' of '+queue.length+' files ready.'+(failed?' '+failed+' could not be converted.':'')+(zipNote?' '+zipNote:''))
  }finally{busy=false;job=null;refresh()}
}
window.addEventListener('pagehide',e=>{if(!e.persisted)clearResults()});refresh();say('Choose a PDF to start.')