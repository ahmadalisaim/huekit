import {registerWorkflowReceiver,chooseWorkflowFile} from '../../shared/workflow.js'
import {bindDropzone} from '../../shared/dropzone.js'
const $=id=>document.getElementById(id)
const status=text=>{$('status').textContent=text}
const LIMIT=30_000_000
let worker=null,timer,url=null
const passwords=()=>[$('pass'),$('confirm'),$('owner'),$('owner-confirm')]
function scorePassword(p){
 if(!p)return null
 let score=0
 if(p.length>=8)score++
 if(p.length>=12)score++
 if(/[a-z]/.test(p)&&/[A-Z]/.test(p))score++
 if(/\d/.test(p))score++
 if(/[^a-zA-Z0-9]/.test(p)||p.length>=18)score++
 if(p.trim().length<8)return {pct:20,label:'Too short',color:'#c0394d'}
 if(score<=2)return {pct:45,label:'Fair',color:'#c47f17'}
 if(score<=3)return {pct:75,label:'Good',color:'#2c7be5'}
 return {pct:100,label:'Strong',color:'#1c8454'}
}
function updateStrength(){
 const res=scorePassword($('pass').value),wrap=$('strength-wrap')
 if(!wrap)return
 if(!res){wrap.hidden=true;return}
 wrap.hidden=false;$('strength-fill').style.width=res.pct+'%';$('strength-fill').style.backgroundColor=res.color
 $('strength-label').textContent=res.label;$('strength-label').style.color=res.color
}
function readPermissions(){
 const print=$('perm-print')?.value||'full',extract=$('perm-extract')?.checked??true,annotate=$('perm-annotate')?.checked??true
 if(print==='full'&&extract&&annotate)return undefined
 return {print,extract,annotate,form:annotate}
}
function forget(){for(const p of passwords()){p.value='';p.type='password'}$('show').checked=false;updateStrength()}
function invalidate(){if(url)URL.revokeObjectURL(url);url=null;$('download').removeAttribute('href');$('result').hidden=true}
function stop(){clearTimeout(timer);worker?.terminate();worker=null}
function chosen(){return $('file').files[0]}
function validSecret(p){return p.trim().length>=8&&!/[\x00-\x1f\x7f]/.test(p)&&new TextEncoder().encode(p).length<=127}
function valid(){const p=$('pass').value,o=$('owner').value;return !!chosen()&&validSecret(p)&&p===$('confirm').value&&(!readPermissions()||(validSecret(o)&&o!==p&&o===$('owner-confirm').value))}
function update(){$('owner-fields').hidden=!readPermissions();const busy=!!worker;$('file').disabled=busy;$('settings').disabled=busy||!chosen();$('run').disabled=busy||!valid();$('clear').hidden=!chosen();$('clear').textContent=busy?'Cancel':'Start over'}
function reset(){stop();forget();invalidate();$('file').value='';$('file-info').textContent='Up to 30 MB. Your original stays unchanged.';status('');update()}
$('file').onchange=()=>{forget();invalidate();const f=chosen();if(!f||!f.size||f.size>LIMIT){reset();status('Choose a non-empty PDF up to 30 MB.');return}$('file-info').textContent=f.name;status('');update()}
$('show').onchange=()=>{for(const p of passwords())p.type=$('show').checked?'text':'password'}
for(const p of passwords())p.oninput=()=>{invalidate();updateStrength();const a=$('pass').value,b=$('confirm').value;status(new TextEncoder().encode(a).length>127?'Use a password of no more than 127 UTF-8 bytes.':/[\x00-\x1f\x7f]/.test(a)?'Control characters are not supported.':b&&a!==b?'Passwords do not match.':'');update()}
for(const id of ['perm-print','perm-extract','perm-annotate'])$(id).onchange=()=>{invalidate();if(!readPermissions()){$('owner').value='';$('owner-confirm').value=''}status('');update()}
$('clear').onclick=reset
$('run').onclick=()=>{
 if(worker||!valid())return
 invalidate()
 try{
  worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});const active=worker
  const fail=text=>{if(worker!==active)return;stop();forget();status(text);update()}
  worker.onerror=()=>fail('The local encryption engine could not run. No copy was created.')
  worker.onmessage=({data})=>{if(worker!==active)return;if(data.error){fail(data.error);return}stop();forget();url=URL.createObjectURL(new Blob([data.output],{type:'application/pdf'}));$('download').href=url;$('download').download=(chosen().name.replace(/\.pdf$/i,'')||'Document')+'-protected.pdf';$('result').hidden=false;status('Ready. Opening the downloaded copy will require your password.');update()}
  timer=setTimeout(()=>fail('This file took too long to process. No copy was created.'),120000)
  const engine=new URL('../../protect-pdf/index.js',document.baseURI).href
  worker.postMessage({file:chosen(),password:$('pass').value,engine,permissions:readPermissions(),ownerPassword:readPermissions()?$('owner').value:undefined});forget();update();status('Encrypting on this device…')
 }catch{stop();forget();status('The local engine could not start. No copy was created.');update()}
}
window.addEventListener('pagehide',reset);update()
bindDropzone($('drop'),files=>{if(files.length>1){status('Choose one PDF at a time.');return}if(files[0])chooseWorkflowFile($('file'),files[0])},{disabled:()=>Boolean(worker)})
registerWorkflowReceiver('protect-pdf',()=>!chosen()&&!worker,f=>chooseWorkflowFile($('file'),f)&&chosen()?.size===f.size)
