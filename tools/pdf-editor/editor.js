import '@fontsource-variable/manrope'
import * as pdf from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { PDFDocument, degrees } from 'pdf-lib'
pdf.GlobalWorkerOptions.workerSrc=worker
const $=id=>document.getElementById(id), ctx=id=>$(id).getContext('2d')
let doc, bytes, fname='', num=1, zoom=1, vp, k=1, marks=[], selected=null, past=[], future=[], gesture, renderId=0, job, opening=false, exporting=false
const pics=new Map(), current=()=>marks.filter(m=>m.page===num), chosen=()=>marks.find(m=>m.id===selected)
const say=s=>{$('status').textContent=s}, limit=(x,a,b)=>Math.max(a,Math.min(x,b))
function controls(){for(const [id,d] of Object.entries({prev:num<=1,next:!doc||num>=doc.numPages,undo:!past.length,redo:!future.length,remove:!chosen(),plus:zoom>=2,minus:zoom<=.5,export:exporting||opening||!doc}))$(id).disabled=!!d}
function save(){past.push(structuredClone(marks));if(past.length>75)past.shift();future=[]}
function history(a,b){if(!a.length)return;b.push(marks);marks=a.pop();selected=null;paint()}
$('undo').onclick=()=>history(past,future);$('redo').onclick=()=>history(future,past)
function art(c,m){const {x,y,w,h}=m;c.save();c.translate(x,y);c.fillStyle=m.color;c.strokeStyle=m.color
 if(m.kind==='highlight'){c.globalAlpha=.36;c.fillStyle='#ffcb22';c.fillRect(0,0,w,h)}
 else if(m.kind==='rectangle'){c.lineWidth=Math.min(2,w/4,h/4);const t=c.lineWidth/2;c.strokeRect(t,t,w-2*t,h-2*t)}
 else if(m.kind==='image'){const img=pics.get(m.pic);if(img)c.drawImage(img,0,0,w,h)}
 else {c.scale(w/m.baseW,h/m.baseH);c.font=m.font;c.textBaseline='top';c.fillText(m.text,2,1)}
 c.restore()}
function paint(){if(!vp)return;const c=ctx('marks'),can=$('marks');c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,can.width,can.height);c.setTransform(can.width/vp.width,0,0,can.height/vp.height,0,0);current().forEach(m=>art(c,m));const m=chosen();if(m&&m.page===num){c.strokeStyle='#6652be';c.lineWidth=1.5/k;c.setLineDash([4/k,3/k]);c.strokeRect(m.x,m.y,m.w,m.h);c.setLineDash([]);c.fillStyle='#59469b';c.fillRect(m.x+m.w-5/k,m.y+m.h-5/k,10/k,10/k)}controls()}
async function render(){if(!doc)return;const seq=++renderId;if(job){job.cancel();try{await job.promise}catch{}}
 const p=await doc.getPage(num);if(seq!==renderId)return;vp=p.getViewport({scale:1});const room=$('sheet').parentElement.clientWidth-(innerWidth<=720?12:26)
 k=limit(room/vp.width,.08,1.45)*zoom;const factor=Math.min(2,devicePixelRatio||1,3000/(Math.max(vp.width,vp.height)*k));const view=p.getViewport({scale:k*factor});for(const id of ['page','marks']){const c=$(id);c.width=Math.max(1,Math.round(view.width));c.height=Math.max(1,Math.round(view.height));c.style.width=vp.width*k+'px';c.style.height=vp.height*k+'px'}
 $('counter').textContent=num+' / '+doc.numPages;$('scale').textContent=Math.round(zoom*100)+'%';paint();job=p.render({canvasContext:ctx('page'),viewport:view});try{await job.promise}catch(e){if(e.name!=='RenderingCancelledException')say('Page preview failed: '+e.message)}}
async function openFile(f){if(!f||opening||exporting)return;if(f.size>100*1024*1024){say('Choose a PDF under 100 MB.');return}if(marks.length&&!confirm('Discard the current marks and open another PDF?'))return
 opening=true;controls();let candidate;try{const data=new Uint8Array(await f.arrayBuffer());candidate=await pdf.getDocument({data:data.slice(),isEvalSupported:false}).promise;await candidate.getPage(1);const old=doc;doc=candidate;candidate=null;bytes=data;fname=f.name;num=zoom=1;selected=null;marks=[];past=[];future=[];pics.clear();$('studio').hidden=false;$('name').textContent=f.name;await render();if(old)await old.destroy();say('Ready. Add a mark, then drag it into position.')}catch(e){if(candidate)await candidate.destroy();say(e.name==='PasswordException'?'Password-protected files are not supported.':'Cannot open this PDF: '+e.message)}finally{opening=false;controls()}}
$('file').onchange=e=>{openFile(e.target.files[0]);e.target.value=''};for(const ev of ['dragover','drop'])$('drop').addEventListener(ev,e=>{e.preventDefault();if(ev==='drop')openFile(e.dataTransfer.files[0])})
for(const [id,delta] of [['prev',-1],['next',1]])$(id).onclick=()=>{num=limit(num+delta,1,doc.numPages);selected=null;render()}
for(const [id,d] of [['minus',-.25],['plus',.25]])$(id).onclick=()=>{zoom=limit(zoom+d,.5,2);render()}
let rt;window.addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(render,180)})
function add(a){if(!vp)return;save();const fit=Math.min(1,.9*vp.width/a.w,.9*vp.height/a.h);a.w*=fit;a.h*=fit;const m={...a,id:crypto.randomUUID(),page:num,x:(vp.width-a.w)/2,y:(vp.height-a.h)/2,color:$('color').value};marks.push(m);selected=m.id;paint();$('marks').focus({preventScroll:true})}
for(const id of ['text','typed'])$(id).onclick=()=>{const text=$('words').value.trim();if(!text){say('Enter text or a name first.');return}const size=limit(+$('size').value||18,5,96);const font=(id==='typed'?'italic ':'')+size+'px '+(id==='typed'?'Georgia,serif':'Arial,sans-serif');const c=ctx('marks');c.font=font;const w=Math.ceil(c.measureText(text).width)+6,h=size*1.45;add({kind:id,w,h,baseW:w,baseH:h,text,font})}
$('highlight').onclick=()=>add({kind:'highlight',w:125,h:18});$('rectangle').onclick=()=>add({kind:'rectangle',w:110,h:50})
function remove(){if(!chosen())return;save();marks=marks.filter(m=>m.id!==selected);selected=null;paint()}$('remove').onclick=remove
function pos(e){const r=$('marks').getBoundingClientRect();return [(e.clientX-r.left)*vp.width/r.width,(e.clientY-r.top)*vp.height/r.height]}
$('marks').onpointerdown=e=>{const [x,y]=pos(e),old=chosen();let resize=old&&Math.abs(old.x+old.w-x)<11/k&&Math.abs(old.y+old.h-y)<11/k;const m=resize?old:current().reverse().find(a=>x>=a.x&&x<=a.x+a.w&&y>=a.y&&y<=a.y+a.h);selected=m?.id??null;if(m){gesture={x,y,old:{...m},resize,saved:false};$('marks').setPointerCapture(e.pointerId)}paint()}
$('marks').onpointermove=e=>{if(!gesture)return;const [x,y]=pos(e),{old,resize}=gesture,dx=x-gesture.x,dy=y-gesture.y,m=chosen();if(!m||(!dx&&!dy))return;if(!gesture.saved){save();gesture.saved=true}if(resize){m.w=limit(old.w+dx,4,vp.width-m.x);m.h=limit(old.h+dy,4,vp.height-m.y)}else{m.x=limit(old.x+dx,0,vp.width-m.w);m.y=limit(old.y+dy,0,vp.height-m.h)}paint()}
$('marks').onpointerup=$('marks').onpointercancel=()=>gesture=null
$('marks').onkeydown=e=>{const m=chosen();if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();remove();return}if(!m||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();save();const d=e.shiftKey?10:1;m.x=limit(m.x+(e.key==='ArrowRight'?d:e.key==='ArrowLeft'?-d:0),0,vp.width-m.w);m.y=limit(m.y+(e.key==='ArrowDown'?d:e.key==='ArrowUp'?-d:0),0,vp.height-m.h);paint()}
async function addImage(url){const img=new Image();img.src=url;await img.decode();const id=crypto.randomUUID();pics.set(id,img);const w=Math.min(200,img.width);add({kind:'image',w,h:w*img.height/img.width,pic:id})}
$('picture').onclick=()=>$('img').click();$('img').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;if(!['image/png','image/jpeg'].includes(f.type)||f.size>8e6){say('Choose a PNG or JPEG under 8 MB.');return}const url=URL.createObjectURL(f);try{await addImage(url)}catch{say('Could not read the image.')}finally{URL.revokeObjectURL(url)}}
const ink=$('ink'),ic=ctx('ink');let drawing=false,dirty=false;function clear(){ic.clearRect(0,0,ink.width,ink.height);dirty=false;$('accept').disabled=true}
$('draw').onclick=()=>{clear();$('pad').showModal()};$('clear').onclick=clear;$('cancel').onclick=()=>$('pad').close()
function ip(e){const r=ink.getBoundingClientRect();return [(e.clientX-r.left)*ink.width/r.width,(e.clientY-r.top)*ink.height/r.height]}
ink.onpointerdown=e=>{drawing=true;ink.setPointerCapture(e.pointerId);ic.strokeStyle=$('color').value;ic.lineWidth=4;ic.lineCap='round';ic.beginPath();ic.moveTo(...ip(e))}
ink.onpointermove=e=>{if(!drawing)return;ic.lineTo(...ip(e));ic.stroke();dirty=true;$('accept').disabled=false};ink.onpointerup=ink.onpointercancel=()=>drawing=false
$('accept').onclick=async()=>{if(dirty){await addImage(ink.toDataURL());$('pad').close()}}
$('export').onclick=async()=>{if(exporting||!doc)return;exporting=true;controls();const snapshot=structuredClone(marks);try{const target=await PDFDocument.load(bytes);for(const n of [...new Set(snapshot.map(m=>m.page))]){const pg=target.getPage(n-1),view=(await doc.getPage(n)).getViewport({scale:1})
 for(const m of snapshot.filter(m=>m.page===n)){const tile=document.createElement('canvas'),s=Math.min(3,2400/Math.max(m.w,m.h));tile.width=Math.max(1,Math.ceil(m.w*s));tile.height=Math.max(1,Math.ceil(m.h*s));const c=tile.getContext('2d');c.scale(tile.width/m.w,tile.height/m.h);art(c,{...m,x:0,y:0});const image=await target.embedPng(tile.toDataURL());const [x,y]=view.convertToPdfPoint(m.x,m.y+m.h),[rx,ry]=view.convertToPdfPoint(m.x+m.w,m.y+m.h),[tx,ty]=view.convertToPdfPoint(m.x,m.y);pg.drawImage(image,{x,y,width:Math.hypot(rx-x,ry-y),height:Math.hypot(tx-x,ty-y),rotate:degrees(view.rotation)})}}
 const data=await target.save();const url=URL.createObjectURL(new Blob([data],{type:'application/pdf'}));const a=document.createElement('a');a.href=url;a.download=fname.replace(/\.pdf$/i,'')+'-edited.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),30_000);say('Edited copy downloaded. Your original is untouched.')}catch(e){say('Export failed: '+e.message)}finally{exporting=false;controls()}}

document.getElementById("file").disabled=false
