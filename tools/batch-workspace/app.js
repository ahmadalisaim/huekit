import {kind,processOne,createBatchSession,makeName,INPUT_LIMIT,OUTPUT_LIMIT,ZIP_LIMIT} from './operations.js'
import { mountResultActions } from '../../shared/workflow-results.js'
import { bindDropzone } from '../../shared/dropzone.js'
const $=id=>document.getElementById(id), rows=[]
const fmt=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(0)+' KB':(n/1048576).toFixed(1)+' MB'
const el=(tag,cls,txt)=>{const a=document.createElement(tag);if(cls)a.className=cls;if(txt!==undefined)a.textContent=txt;return a}
let active=null,packing=false,archiveURL=null
const completed=r=>!!r.blob||r.state==='Unchanged'
const ready=()=>rows.filter(r=>r.blob)
const queued=()=>rows.filter(r=>!completed(r))
const pdfHelp={
 reduce:'Up to 60 MB each. If no smaller copy is found, the original is kept.',
 convert:'100 pages per PDF, 200 pages per run. Uses selectable text; for OCR or custom layouts, use PDF Converter.',
 extract:'One PDF per input. The range must exist in each file. Bookmarks, links and form behavior may not carry over.',
 protect:'One password for all PDFs in this run. At least 8 characters. Locked or signed files are skipped. Up to 30 MB each.',
 unlock:'Remove a known password shared by all PDFs in this run (use the owner password for any restricted PDF). Up to 30 MB each.'
}
function invalidateArchive(){if(archiveURL)URL.revokeObjectURL(archiveURL);archiveURL=null}
function forget(r){if(r.url)URL.revokeObjectURL(r.url);r.url=null;r.blob=null;r.output='';r.state='Queued';r.note=''}
function clearSecret(){$('pass').value='';$('confirm').value=''}
function passwordOK(){const action=$('pdfAction').value,p=$('pass').value;if(/[\x00-\x1f\x7f]/.test(p)||new TextEncoder().encode(p).length>127)return false;if(action==='unlock')return p.length>0;return p.trim().length>=8&&p===$('confirm').value}
function config(){return {pdfAction:$('pdfAction').value,level:$('level').value,pdfFormat:$('pdfFormat').value,range:$('range').value.trim(),password:$('pass').value,imageFormat:$('imageFormat').value,scale:+$('size').value,quality:+$('quality').value}}
function draw(){
 const busy=!!active||packing,action=$('pdfAction').value,hasPdf=rows.some(r=>r.type==='pdf'),needPass=queued().some(r=>r.type==='pdf')&&(action==='protect'||action==='unlock'),out=ready()
 $('work').hidden=!rows.length;$('pdfSettings').hidden=!hasPdf;$('imageSettings').hidden=!rows.some(r=>r.type==='image')
 $('levelLabel').hidden=action!=='reduce';$('convertLabel').hidden=action!=='convert';$('rangeLabel').hidden=action!=='extract';$('passwords').hidden=action!=='protect'&&action!=='unlock'
 $('confirmWrap').hidden=action!=='protect';$('passLabel').textContent=action==='unlock'?'PDF password (owner password for restricted PDFs)':'Opening password'
 $('pdfHelp').textContent=pdfHelp[action];$('heading').textContent='Your queue · '+rows.length
 $('choose').disabled=$('files').disabled=$('clear').disabled=$('pdfSettings').disabled=$('imageSettings').disabled=busy
 $('choose').textContent=rows.length?'Add more files':'Choose files'
 $('run').disabled=busy||!queued().length||(needPass&&!passwordOK())||(action==='extract'&&hasPdf&&!$('range').value.trim())
 $('run').textContent=active?'Processing…':queued().length?'Process '+queued().length+' file'+(queued().length===1?'':'s'):'Processed'
 $('cancel').hidden=!active;$('zip').hidden=out.length<2;$('zip').disabled=busy||out.reduce((s,r)=>s+r.blob.size,0)>ZIP_LIMIT
 $('zip').textContent=packing?'Packing ZIP…':out.reduce((s,r)=>s+r.blob.size,0)>ZIP_LIMIT?'ZIP exceeds 32 MB; use individual downloads':'Download ZIP ('+out.length+')'
 document.getElementById('queue').setAttribute('aria-busy',String(busy));document.documentElement.dataset.busy=String(busy)
 const frag=document.createDocumentFragment()
 for(const r of rows){
  const li=el('li');li.dataset.state=r.state
  const caption=el('div','file'),name=el('strong','',r.file.name),info=el('small',r.state==='Failed'?'bad':r.blob?'ready':'',fmt(r.file.size)+' · '+r.state+(r.note?' · '+r.note:'')+(r.blob?' · '+fmt(r.blob.size):''));caption.append(name,info)
  const actions=el('div','actions')
  if(r.blob){const a=el('a','download','Download');a.href=r.url;a.download=r.output;a.setAttribute('aria-label','Download '+r.output);actions.append(a);if(!busy&&!(r.type==='pdf'&&action==='protect')){const host=el('span','result-actions-host');actions.append(host);mountResultActions(host,{source:'batch-workspace',file:()=>r.blob?new File([r.blob],r.output,{type:r.blob.type}):null,status:msg=>{$('status').textContent=msg}}).refresh()}}
  const del=el('button','','Remove');del.type='button';del.disabled=busy;del.setAttribute('aria-label','Remove '+r.file.name);del.onclick=()=>{if(busy)return;invalidateArchive();rows.splice(rows.indexOf(r),1);forget(r);if(!rows.some(v=>v.type==='pdf'))clearSecret();$('status').textContent='';draw()};actions.append(del)
  li.append(caption,actions);frag.append(li)
 }
 $('queue').replaceChildren(frag)
}
function add(files){
 if(active||packing)return;let total=rows.reduce((n,r)=>n+r.file.size,0),ignored=[]
 for(const file of files){if(rows.length>=20){ignored.push('The queue holds up to 20 files.');break}if(total+file.size>INPUT_LIMIT){ignored.push(file.name+': exceeds the 100 MB total limit.');continue}
  const type=kind(file);if(!type){ignored.push(file.name+': unsupported file type.');continue}
  rows.push({file,type,state:'Queued',note:'',url:null,blob:null});total+=file.size}
 $('error').textContent=ignored.join('\n');$('status').textContent='';$('progress').hidden=true;draw()
}
$('choose').onclick=()=>$('files').click();$('files').onchange=()=>{add([...$('files').files]);$('files').value=''}
bindDropzone($('drop'),files=>add(files),{disabled:()=>Boolean(active)||packing})
for(const [id,type] of [['pdfSettings','pdf'],['imageSettings','image']]){
 $(id).addEventListener('input',ev=>{if(active||packing)return;invalidateArchive();for(const r of rows)if(r.type===type&&!(ev.target.id==='pass'&&$('pdfAction').value==='unlock'&&completed(r)))forget(r)
  if(ev.target.id==='pdfAction')clearSecret();$('status').textContent='';$('progress').hidden=true;draw()})
}
function reset(){invalidateArchive();for(const r of rows)forget(r);rows.length=0;clearSecret();$('status').textContent=$('error').textContent='';$('progress').hidden=true;draw()}
$('clear').onclick=reset
$('cancel').onclick=()=>{active?.abort();$('cancel').disabled=true;$('status').textContent='Stopping…'}
$('run').onclick=async()=>{
 if($('run').disabled)return
 invalidateArchive();const s=config(),todo=queued(),ctrl=active=new AbortController(),used=new Set(ready().map(r=>r.output.toLowerCase())),tally={pages:0},session=createBatchSession()
 clearSecret();$('error').textContent='';$('progress').hidden=false;$('progress').max=todo.length;$('progress').value=0;$('cancel').disabled=false
 let index=0,bytes=ready().reduce((n,r)=>n+r.blob.size,0)
 try{for(const r of todo){
  if(ctrl.signal.aborted)break
  r.state='Processing';r.note='Opening file…';$('status').textContent='Processing '+(++index)+' of '+todo.length+': '+r.file.name;draw()
  try{const result=await processOne(r,s,ctrl.signal,note=>{if(ctrl.signal.aborted||r.note===note)return;r.note=note;draw()},tally,session)
   if(ctrl.signal.aborted)throw Error('Stopped.')
   if(result.unchanged){r.state='Unchanged';r.note=result.note}
   else{if(bytes+result.blob.size>OUTPUT_LIMIT)throw Error('Results exceed 100 MB. Save and remove earlier results, then try again.')
    r.output=makeName(r.file.name,result.suffix,result.ext,used);r.url=URL.createObjectURL(result.blob);r.blob=result.blob;r.state='Ready';r.note=result.note;bytes+=result.blob.size}
  }catch(e){r.state=ctrl.signal.aborted?'Queued':'Failed';r.note=ctrl.signal.aborted?'':(e?.message||'Could not process this file.')}
  $('progress').value=index;draw();await new Promise(r=>setTimeout(r,0))
 }}finally{session.close();s.password='';active=null;const errors=rows.filter(r=>r.state==='Failed').length,untouched=rows.filter(r=>r.state==='Unchanged').length
 $('status').textContent=(ctrl.signal.aborted?'Stopped. ':'Finished. ')+ready().length+' ready'+(untouched?', '+untouched+' unchanged':'')+(errors?', '+errors+' failed':'')+'. Originals are unchanged.';draw()}
}
$('zip').onclick=async()=>{
 if($('zip').disabled||active||packing)return;packing=true;draw()
 try{if(!archiveURL){const {zipSync}=await import('fflate');const entries=Object.create(null);for(const r of ready())entries[r.output]=new Uint8Array(await r.blob.arrayBuffer());archiveURL=URL.createObjectURL(new Blob([zipSync(entries,{level:0})],{type:'application/zip'}))}
 const a=el('a');a.href=archiveURL;a.download='HueKit-batch.zip';document.body.append(a);a.click();a.remove()}
 catch{$('error').textContent='Could not create ZIP. Use the individual downloads instead.'}
 finally{packing=false;draw()}
}
window.addEventListener('pagehide',()=>{active?.abort();invalidateArchive();for(const r of rows)forget(r);rows.length=0;clearSecret()});draw()