import {registerWorkflowReceiver} from '../../shared/workflow.js'
import {zipSync} from 'fflate'
import {inspect,transform,outputName} from './engine.js'
import { mountResultActions } from '../../shared/workflow-results.js'
const $=id=>document.getElementById(id),items=[],MB=1024*1024;let busy=false
const size=n=>n<MB?Math.max(1,Math.round(n/1024))+' KB':(n/MB).toFixed(1)+' MB'
const make=(tag,txt,cls)=>{const e=document.createElement(tag);e.textContent=txt;if(cls)e.className=cls;return e}
function free(i){if(i.url)URL.revokeObjectURL(i.url);delete i.url;delete i.out;delete i.name;delete i.error}
function invalidate(){items.forEach(free);$('status').textContent='';draw()}
function draw(){
 $('workspace').hidden=!items.length;$('count').textContent='('+items.length+')';$('items').replaceChildren()
 for(const i of items){const li=make('li',''),info=make('div',i.file.name,'name');info.append(make('small',i.error||size(i.file.size)+(i.out?' → '+size(i.out.blob.size)+' · '+i.out.width+' × '+i.out.height+' px':'')));li.append(info)
 if(i.url){const a=make('a','Download','download');a.href=i.url;a.download=i.name;li.append(a);if(!busy){const host=make('span','','result-actions-host');li.append(host);mountResultActions(host,{source:'image-toolkit',file:()=>i.out?new File([i.out.blob],i.name,{type:i.out.blob.type}):null,status:msg=>{$('status').textContent=msg}}).refresh()}}
 const rm=make('button','Remove');rm.setAttribute('aria-label','Remove '+i.file.name);rm.disabled=busy;rm.onclick=()=>{free(i);items.splice(items.indexOf(i),1);$('status').textContent='';draw()};li.append(rm);$('items').append(li)}
 $('zip').hidden=items.filter(i=>i.out).length<2
 for(const el of document.querySelectorAll('#workspace input,#workspace select,#workspace button,#choose,#files'))el.disabled=busy
 $('px').hidden=$('resize').value!=='pixels';$('pctrow').hidden=$('resize').value!=='percent';$('qualityrow').hidden=$('format').value==='image/png';$('qout').textContent=$('quality').value+'%'
}
async function add(files){if(busy)return;busy=true;draw();const errors=[];let total=items.reduce((s,i)=>s+i.file.size,0)
 for(const file of files){try{if(items.length>=20||total+file.size>100*MB)throw Error('Batch limit: 20 files and 100 MB total.');if(!file.size)throw Error('File is empty.');const type=await inspect(file);items.push({file,type});total+=file.size}catch(e){errors.push(file.name+': '+e.message)}}
 $('error').textContent=errors.join('\n');$('status').textContent='';busy=false;draw()}
$('files').onchange=e=>{const files=Array.from(e.target.files);e.target.value='';void add(files)}
$('choose').onclick=()=>$('files').click();$('clear').onclick=()=>{items.forEach(free);items.length=0;$('error').textContent='';$('status').textContent='';draw()}
for(const event of ['dragenter','dragover','dragleave','drop'])$('drop').addEventListener(event,e=>{e.preventDefault();$('drop').classList.toggle('over',event==='dragenter'||event==='dragover');if(event==='drop')void add(Array.from(e.dataTransfer.files))})
$('workspace').addEventListener('input',invalidate)
function settings(){return {mode:$('resize').value,width:$('w').valueAsNumber,height:$('h').valueAsNumber,percent:$('pct').valueAsNumber,lock:$('lock').checked,crop:['left','top','right','bottom'].map(id=>$(id).valueAsNumber),format:$('format').value,quality:$('quality').valueAsNumber}}
$('run').onclick=async()=>{if(busy)return;busy=true;items.forEach(free);draw();$('error').textContent='';const s=settings(),used=new Set();let done=0,bytes=0
 try{for(const [index,i] of items.entries()){try{$('status').textContent='Processing '+(index+1)+' of '+items.length+'…';const out=await transform(i.file,s,i.type);if(bytes+out.blob.size>100*MB)throw Error('Batch output exceeds 100 MB; use fewer images or smaller dimensions.');bytes+=out.blob.size;i.out=out;i.url=URL.createObjectURL(out.blob);i.name=outputName(i.file.name,out.blob.type,used);done++}catch(e){i.error=e.message||'Cannot process this image.'}}}finally{busy=false;draw();$('status').textContent=done+' of '+items.length+' ready. '+(done<items.length?'Check the messages beside your images.':'Choose a download below.')}}
$('zip').onclick=async()=>{if(busy)return;busy=true;draw();try{const archive=Object.create(null);for(const i of items.filter(i=>i.out))archive[i.name]=new Uint8Array(await i.out.blob.arrayBuffer());const url=URL.createObjectURL(new Blob([zipSync(archive,{level:0})],{type:'application/zip'})),a=make('a','');a.href=url;a.download='huekit-images.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)}catch{$('error').textContent='Could not create ZIP. Download images individually.'}finally{busy=false;draw()}}
draw()
registerWorkflowReceiver('image-toolkit',()=>!busy&&!items.length,async file=>{await add([file]);return items.some(i=>i.file===file)})
