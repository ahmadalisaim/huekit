import {mountResultActions} from '../../shared/workflow-results.js'
import {registerWorkflowReceiver} from '../../shared/workflow.js'
import { continuousView } from './continuous.js'
import '@fontsource-variable/manrope'
import { nativeEditor } from './native-ui.js'
import { createWorkspace } from './workspace.js'
import * as pdf from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { PDFDocument, degrees, PDFString, PDFHexString, StandardFonts, rgb, pushGraphicsState, popGraphicsState, concatTransformationMatrix } from 'pdf-lib'
pdf.GlobalWorkerOptions.workerSrc=worker
const $=id=>document.getElementById(id), ctx=id=>$(id).getContext('2d')
let pages=[], blankDoc, doc, docTask, bytes, fname='', num=1, zoom=1, vp, k=1, marks=[], selected=null, past=[], future=[], gesture, renderId=0, job, opening=false, exporting=false
const active=()=>pages[num-1], pics=new Map(), current=()=>marks.filter(m=>m.page===active()?.id), chosen=()=>marks.find(m=>m.id===selected)
const say=s=>{$('status').textContent=s;$('status').hidden=!s}, limit=(x,a,b)=>Math.max(a,Math.min(x,b))
let resultMenu;
function controls(){resultMenu?.refresh();document.body.dataset.desktopBusy=String(opening||exporting);$('file-tools').hidden=!doc;const inactive=!doc||opening||exporting;const style=mode||inline?.kind||chosen()?.kind;const inkTools=['text','typed','rectangle','ellipse','segment','arrow','line','strike'];$('style-tools').hidden=inactive||!inkTools.includes(style);$('font-control').hidden=!['text','typed'].includes(style);for(const d of document.querySelectorAll('.tool-drop')){d.querySelector('summary').setAttribute('aria-disabled',String(inactive));if(inactive)d.open=false}document.querySelector('.selection-actions').hidden=inactive||!!mode||!!inline||!chosen();for(const e of document.querySelectorAll('.tool-strip button,.tool-strip input,#page-tools button'))e.disabled=inactive;for(const [id,d] of Object.entries({prev:num<=1,next:!doc||num>=pages.length,earlier:num<=1,later:num>=pages.length,'delete-page':pages.length<=1,undo:!past.length,redo:!future.length,remove:!chosen(),edit:!['text','typed'].includes(chosen()?.kind),plus:zoom>=2,minus:zoom<=.5,export:exporting||opening||!doc}))$(id).disabled=inactive||!!d}
let originalBytes,renderedPage
const state=()=>({...structuredClone({marks,pages,num}),bytes})
// Keep byte revisions immutable and shared across markup snapshots.
function boundHistory(){
 const seen=new Set();let total=0
 for(let i=past.length-1;i>=0;i--){const b=past[i].bytes;if(!seen.has(b)){total+=b.byteLength;seen.add(b)}if(total>160*1024*1024&&i<past.length-1){past.splice(0,i+1);break}}
}
function busy(value){opening=value;$('studio').inert=value;controls()}
async function parseRevision(data){const task=pdf.getDocument({data:data.slice(),isEvalSupported:false});try{const d=await task.promise;await d.getPage(1);return {task,d}}catch(e){await task.destroy();throw e}}
async function showRevision(data,{task,d}){const old=docTask;docTask=task;doc=d;bytes=data;renderedPage=null;await render();if(old)await old.destroy()}
const native=nativeEditor({state:()=>({bytes,index:active()?.index,page:renderedPage,viewport:vp,scale:k,busy:opening||exporting}),status:say,async apply(source,make){
 if(opening||exporting||bytes!==source)throw Error('The active document changed. Please select the text again.')
 busy(true);try{const data=await make(),parsed=await parseRevision(data);save();await showRevision(data,parsed)}finally{busy(false)}
}})
function save(){past.push(state());if(past.length>75)past.shift();boundHistory();future=[]}
async function history(a,b){if(!a.length||opening||exporting)return
 const snapshot=a[a.length-1];busy(true)
 try{const parsed=bytes!==snapshot.bytes?await parseRevision(snapshot.bytes):null;b.push(state());a.pop();({marks,pages,num}=snapshot);selected=null;if(parsed)await showRevision(snapshot.bytes,parsed);else await render()}
 catch(e){say('Could not restore edit: '+e.message)}finally{busy(false)}
}
$('undo').onclick=()=>history(past,future);$('redo').onclick=()=>history(future,past)
function art(c,m){const {x,y}=m;let {w,h}=m;c.save();c.translate(x,y);let w0=w,h0=h;if(m.turn){const t=((m.turn%4)+4)%4;if(t===1){c.translate(w,0);c.rotate(Math.PI/2)}if(t===2){c.translate(w,h);c.rotate(Math.PI)}if(t===3){c.translate(0,h);c.rotate(-Math.PI/2)}if(t%2){w0=h;h0=w}}w=w0;h=h0;c.fillStyle=m.color;c.strokeStyle=m.color
 if(m.kind==='highlight'){c.globalAlpha=.36;c.fillStyle='#ffcb22';c.fillRect(0,0,w,h)}
 else if(m.kind==='line'||m.kind==='strike'){c.fillRect(0,m.kind==='line'?h-2:h/2-1,w,2)}
 else if(m.kind==='note'){c.fillStyle='#ffde57';c.fillRect(0,0,w,h);c.fillStyle='#3c330a';c.fillRect(w*.2,h*.33,w*.6,2);c.fillRect(w*.2,h*.62,w*.42,2)}
 else if(m.kind==='cover'){c.fillStyle='#fff';c.fillRect(0,0,w,h)}
 else if(m.kind==='link'){c.fillStyle='#4675ca44';c.fillRect(0,0,w,h)}
 else if(['formText','check','multi','dropdown'].includes(m.kind)){c.fillStyle='#cedbf380';c.fillRect(0,0,w,h);c.lineWidth=1;c.strokeRect(.5,.5,w-1,h-1)}
 else if(['ellipse','segment','arrow','radio'].includes(m.kind)){c.lineWidth=Math.min(2,w/4,h/4);const t=c.lineWidth/2;c.beginPath();if(m.kind==='ellipse')c.ellipse(w/2,h/2,w/2-t,h/2-t,0,0,2*Math.PI);else if(m.kind==='radio'){const r=Math.min(w/4,h/2)-t;for(const x of [r+t,w-r-t]){c.moveTo(x+r,h/2);c.arc(x,h/2,r,0,2*Math.PI)}}else{c.moveTo(t,h/2);c.lineTo(w-t,h/2);if(m.kind==='arrow'){c.moveTo(w-Math.min(w/2,h/2),t);c.lineTo(w-t,h/2);c.lineTo(w-Math.min(w/2,h/2),h-t)}}c.stroke()}
 else if(m.kind==='rectangle'){c.lineWidth=Math.min(2,w/4,h/4);const t=c.lineWidth/2;c.strokeRect(t,t,w-2*t,h-2*t)}
 else if(m.kind==='image'){const img=pics.get(m.pic);if(img)c.drawImage(img,0,0,w,h)}
 else {c.scale(w/m.baseW,h/m.baseH);c.font=m.font;c.textBaseline='top';c.fillText(m.text,2,1)}
 c.restore()}
function paint(){if(!vp)return;$('marks').classList.toggle('has-selection',!!chosen());const c=ctx('marks'),can=$('marks');c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,can.width,can.height);c.setTransform(can.width/vp.width,0,0,can.height/vp.height,0,0);current().filter(m=>m.id!==inline?.old?.id).forEach(m=>art(c,m));if(region){const d=regionBox(region);art(c,{...d,kind:region.kind,color:color.value})}const m=chosen();if(m&&m.page===active()?.id){c.strokeStyle='#6652be';c.lineWidth=1.5/k;c.setLineDash([4/k,3/k]);c.strokeRect(m.x,m.y,m.w,m.h);c.setLineDash([]);c.fillStyle='#59469b';c.fillRect(m.x+m.w-5/k,m.y+m.h-5/k,10/k,10/k)}controls();positionTools()}
async function pageView(row){if(!row.index&&!blankDoc){const d=await PDFDocument.create();d.addPage([612,792]);blankDoc=await pdf.getDocument({data:await d.save()}).promise}const p=await (row.index?doc:blankDoc).getPage(row.index||1);return {p,rotation:(p.rotate+row.angle)%360}}
async function render(scrollMatch=false,follow=false){if(!doc){workspace.sync();return;}const seq=++renderId;if(job){job.cancel();try{await job.promise}catch{}}
 if(seq!==renderId||!doc)return;const {p,rotation}=await pageView(active());if(seq!==renderId)return;vp=p.getViewport({scale:1,rotation});if(followBox.checked){await flow.prepare();if(seq!==renderId||!doc)return}const ready=flow.sync(active(),vp,follow);const room=document.querySelector('.scroll').clientWidth-(innerWidth<=720?12:26)
 k=limit(room/vp.width,.08,1.45)*zoom;const factor=Math.min(2,devicePixelRatio||1,3000/(Math.max(vp.width,vp.height)*k));const view=p.getViewport({scale:k*factor,rotation});for(const id of ['page','marks']){const c=$(id);if(id==='marks'||!followBox.checked){const w=Math.max(1,Math.round(view.width)),h=Math.max(1,Math.round(view.height));if(c.width!==w)c.width=w;if(c.height!==h)c.height=h}c.style.width=vp.width*k+'px';c.style.height=vp.height*k+'px'}
 $('counter').textContent=num+' / '+pages.length;$('scale').textContent=Math.round(zoom*100)+'%';paint();if(followBox.checked){renderedPage=p;workspace.sync(scrollMatch===true);if(mode==='native')native.refresh();await ready;return}job=p.render({canvasContext:ctx('page'),viewport:view});try{await job.promise}catch(e){if(e.name!=='RenderingCancelledException')say('Page preview failed: '+e.message)}if(seq===renderId){renderedPage=p;workspace.sync(scrollMatch===true);if(mode==='native')native.refresh()}}
async function openFile(f){if(!f||opening||exporting)return;if(f.size>100*1024*1024){say('Choose a PDF under 100 MB.');return}if((marks.length||bytes!==originalBytes)&&!confirm('Discard the current marks and open another PDF?'))return
 opening=true;controls();let candidate;try{const data=new Uint8Array(await f.arrayBuffer());candidate=pdf.getDocument({data:data.slice(),isEvalSupported:false});const nextDoc=await candidate.promise;await nextDoc.getPage(1);const old=docTask;doc=nextDoc;docTask=candidate;candidate=null;arm(null);native.reset();bytes=originalBytes=data;fname=f.name;pages=Array.from({length:doc.numPages},(_,i)=>({id:i+1,index:i+1,angle:0}));num=zoom=1;selected=null;marks=[];past=[];future=[];pics.clear();$('studio').hidden=false;$('landing').hidden=true;$('name').textContent=f.name;await render();if(old)await old.destroy();say('Ready. Add a mark, then drag it into position.');return true}catch(e){if(candidate)await candidate.destroy();say(e.name==='PasswordException'?'Password-protected files are not supported.':'Cannot open this PDF: '+e.message)}finally{opening=false;controls()}}
registerWorkflowReceiver('pdf-editor',()=>!doc&&!opening&&!exporting,openFile)
$('file').onchange=e=>{openFile(e.target.files[0]);e.target.value=''};for(const ev of ['dragover','drop'])$('drop').addEventListener(ev,e=>{e.preventDefault();if(ev==='drop')openFile(e.dataTransfer.files[0])})
for(const [id,delta] of [['prev',-1],['next',1]])$(id).onclick=()=>{num=limit(num+delta,1,pages.length);selected=null;render()}
for(const [id,d] of [['minus',-.25],['plus',.25]])$(id).onclick=()=>{zoom=limit(zoom+d,.5,2);render()}
let rt;window.addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(render,180)})
function add(a,point=null){if(!vp)return;save();const fit=Math.min(1,.9*vp.width/a.w,.9*vp.height/a.h);a.w*=fit;a.h*=fit;const m={...a,id:crypto.randomUUID(),page:active().id,x:point?limit(point[0],0,vp.width-a.w):(vp.width-a.w)/2,y:point?limit(point[1],0,vp.height-a.h):(vp.height-a.h)/2,color:$('color').value};marks.push(m);selected=m.id;paint();$('marks').focus({preventScroll:true})}
let mode=null, inline=null, pending=null, region=null
function arm(kind){
 mode=kind;native.setMode(kind==='native');$('native-text').setAttribute('aria-pressed',String(kind==='native'))
 for(const id of ['text','typed','highlight','rectangle','ellipse','segment','arrow','picture','line','strike','cover','link','formText','check','multi','dropdown','note','radio'])$(id).setAttribute('aria-pressed',String(id===kind))
 $('marks').classList.toggle('placing',!!kind)
 if(kind&&kind!=='native')say('Click or tap the PDF page to place the selected mark.');controls()
}
$('native-text').onclick=()=>arm(mode==='native'?null:'native')
for(const id of ['text','typed'])$(id).onclick=()=>arm(mode===id?null:id)
function editSelected(){const m=chosen();if(m&&['text','typed'].includes(m.kind))begin(m.x,m.y,m.kind,m)}
$('edit').onclick=editSelected
$('marks').ondblclick=()=>{if(!inline)editSelected()}
function begin(x,y,kind,old){
 if(inline)inline.finish()
 const view=vp,pageNum=active().id
 const field=document.createElement('input')
 field.id='inline-text';field.setAttribute('aria-label',kind==='typed'?'Type signature on page':'Type text on page')
 field.type='text';field.maxLength=160;field.autocomplete='off';field.value=old?.text??''
 const size=limit(+$('size').value||18,5,96), font=old?.font??((kind==='typed'?'italic ':'')+size+'px '+(kind==='typed'?'Georgia,serif':'Arial,sans-serif'))
 field.style.left=(x/view.width)*100+'%';field.style.top=(y/view.height)*100+'%';field.style.color=old?.color??$('color').value
 const cssFont=font.replace(/([0-9.]+)px/,(_,v)=>Math.max(16,+v*k)+'px');field.style.font=cssFont
 function finish(cancel=false){
  if(inline?.field!==field)return
  inline=null
  const value=field.value.trim();field.remove()
  if(!cancel&&value&&value!==old?.text){
   save()
   const c=ctx('marks');c.font=font
   const baseW=Math.ceil(c.measureText(value).width)+6,baseH=old?.baseH??size*1.45
   const capX=Math.max(.1,view.width-x),capY=Math.max(.1,view.height-y)
   const w=Math.min(capX,baseW*(old?old.w/old.baseW:1)),h=Math.min(capY,old?.h??baseH)
   const m={kind,font,text:value,baseW,baseH,w,h,x,y,page:pageNum,id:old?.id??crypto.randomUUID(),color:old?.color??$('color').value}
   if(old)marks=marks.map(o=>o.id===old.id?m:o);else marks.push(m)
   selected=m.id
  }
  paint()
  say(cancel?'Text entry cancelled.': 'Ready. Select added text and choose Edit selected text to change it.')
 }
 inline={field,finish,old,kind};arm(null);paint()
 field.addEventListener('keydown',e=>{if(e.key==='Escape'||e.key==='Enter'){e.preventDefault();finish(e.key==='Escape');$('marks').focus({preventScroll:true})}})
 field.addEventListener('blur',()=>finish())
 $('sheet').append(field);field.focus({preventScroll:true});field.select()
}
const presets={highlight:{w:125,h:18},rectangle:{w:110,h:50},ellipse:{w:110,h:50},segment:{w:110,h:12},arrow:{w:110,h:20},line:{w:125,h:12},strike:{w:125,h:12},cover:{w:110,h:38},link:{w:110,h:24},formText:{w:118,h:23},check:{w:17,h:17},multi:{w:118,h:48},dropdown:{w:104,h:24},note:{w:18,h:18},radio:{w:64,h:18}}
for(const kind of Object.keys(presets))$(kind).onclick=()=>arm(mode===kind?null:kind)
function place(x,y){const kind=mode;if(['text','typed'].includes(kind)){begin(x,y,kind);return}arm(null);if(kind==='picture'&&pending){add(pending,[x,y]);pending=null;return}const preset=presets[kind];if(!preset)return;let url,value;if(kind==='note'||kind==='dropdown'){const input=prompt(kind==='note'?'Note text':'Dropdown choices, separated by commas');if(!input?.trim())return;value=kind==='note'?input.trim().slice(0,2000):[...new Set(input.split(',').map(s=>s.trim()).filter(Boolean))].slice(0,30);if(!value.length)return}if(kind==='link'){const input=prompt('Link destination: https:// URL, or # followed by a page number');if(!input)return;if(/^#[0-9]+$/.test(input)&&pages[+input.slice(1)-1]){url={page:pages[+input.slice(1)-1].id}}else try{const u=new URL(input);if(!['http:','https:'].includes(u.protocol))throw Error();url=u.href}catch{say('Enter a valid HTTP or HTTPS link.');return}}add({kind,url,value,...preset},[x,y])}
function remove(){if(!chosen())return;save();marks=marks.filter(m=>m.id!==selected);selected=null;paint()}$('remove').onclick=remove
function pos(e){const r=$('marks').getBoundingClientRect();return [(e.clientX-r.left)*vp.width/r.width,(e.clientY-r.top)*vp.height/r.height]}
$('marks').onpointerdown=e=>{if(e.button!==0||opening||exporting||mode==='native')return;const [x,y]=pos(e);if(mode){e.preventDefault();if(['highlight','line','strike'].includes(mode)){region={x,y,kind:mode,end:[x,y]};document.getElementById("marks").setPointerCapture(e.pointerId)}else place(x,y);return}const old=chosen();let resize=old&&Math.abs(old.x+old.w-x)<11/k&&Math.abs(old.y+old.h-y)<11/k;const m=resize?old:current().reverse().find(a=>x>=a.x&&x<=a.x+a.w&&y>=a.y&&y<=a.y+a.h);selected=m?.id??null;if(m){gesture={x,y,old:{...m},resize,saved:false};$('marks').setPointerCapture(e.pointerId)}paint()}
$('marks').onpointermove=e=>{if(region){region.end=pos(e);paint();return}if(!gesture)return;const [x,y]=pos(e),{old,resize}=gesture,dx=x-gesture.x,dy=y-gesture.y,m=chosen();if(!m||(!dx&&!dy))return;if(!gesture.saved){save();gesture.saved=true}if(resize){m.w=limit(old.w+dx,4,vp.width-m.x);m.h=limit(old.h+dy,4,vp.height-m.y)}else{m.x=limit(old.x+dx,0,vp.width-m.w);m.y=limit(old.y+dy,0,vp.height-m.h)}paint()}
function regionBox(r){const X=limit(r.end[0],0,vp.width),Y=limit(r.end[1],0,vp.height);return {x:Math.min(r.x,X),y:Math.min(r.y,Y),w:Math.abs(X-r.x),h:Math.abs(Y-r.y)}}
$('marks').onpointerup=()=>{gesture=null;if(region){const r=region,d=regionBox(r);region=null;if(d.w>=3&&d.h>=3){arm(null);add({kind:r.kind,w:d.w,h:d.h},[d.x,d.y])}else place(r.x,r.y)}}
$('marks').onpointercancel=()=>{gesture=null;region=null;paint()}
$('marks').onkeydown=e=>{const m=chosen();if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();remove();return}if(m&&e.key==='Enter'){e.preventDefault();editSelected();return}if(!m||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();save();const d=e.shiftKey?10:1;m.x=limit(m.x+(e.key==='ArrowRight'?d:e.key==='ArrowLeft'?-d:0),0,vp.width-m.w);m.y=limit(m.y+(e.key==='ArrowDown'?d:e.key==='ArrowUp'?-d:0),0,vp.height-m.h);paint()}
async function addImage(url){const img=new Image();img.src=url;await img.decode();const id=crypto.randomUUID();pics.set(id,img);const w=Math.min(200,img.width);pending={kind:'image',w,h:w*img.height/img.width,pic:id};arm('picture')}
$('picture').onclick=()=>$('img').click();$('upload-signature').onclick=()=>{$('pad').close();$('img').click()};$('img').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;if(!['image/png','image/jpeg'].includes(f.type)||f.size>8e6){say('Choose a PNG or JPEG under 8 MB.');return}const url=URL.createObjectURL(f);try{await addImage(url)}catch{say('Could not read the image.')}finally{URL.revokeObjectURL(url)}}
const ink=$('ink'),ic=ctx('ink');let drawing=false,dirty=false;function clear(){ic.clearRect(0,0,ink.width,ink.height);dirty=false;$('accept').disabled=true}
$('draw').onclick=()=>{arm(null);clear();$('pad').showModal()};$('clear').onclick=clear;$('cancel').onclick=()=>$('pad').close()
function ip(e){const r=ink.getBoundingClientRect();return [(e.clientX-r.left)*ink.width/r.width,(e.clientY-r.top)*ink.height/r.height]}
ink.onpointerdown=e=>{drawing=true;ink.setPointerCapture(e.pointerId);ic.strokeStyle=$('color').value;ic.lineWidth=4;ic.lineCap='round';ic.beginPath();ic.moveTo(...ip(e))}
ink.onpointermove=e=>{if(!drawing)return;ic.lineTo(...ip(e));ic.stroke();dirty=true;$('accept').disabled=false};ink.onpointerup=ink.onpointercancel=()=>drawing=false
$('accept').onclick=async()=>{if(dirty){await addImage(ink.toDataURL());$('pad').close()}}
async function exportFile(){if(opening||exporting||!doc)return null;exporting=true;controls();const snapshot=structuredClone(marks);try{const target=await PDFDocument.load(bytes),original=target.getPages();const order=structuredClone(pages);for(let i=original.length-1;i>=0;i--)target.removePage(i);const output=order.map((row,i)=>target.insertPage(i,row.index?original[row.index-1]:[612,792]));let textFont;for(const [i,row] of order.entries()){const n=row.id,pg=output[i],{p,rotation}=await pageView(row),view=p.getViewport({scale:1,rotation});if(row.angle)pg.setRotation(degrees(rotation))
 for(const m of snapshot.filter(m=>m.page===n)){
 if(m.kind==='note'){
 const [x0,y0]=view.convertToPdfPoint(m.x,m.y),[x1,y1]=view.convertToPdfPoint(m.x+m.w,m.y+m.h),c=target.context
 pg.node.addAnnot(c.register(c.obj({Type:'Annot',Subtype:'Text',Rect:[Math.min(x0,x1),Math.min(y0,y1),Math.max(x0,x1),Math.max(y0,y1)],Contents:PDFHexString.fromText(m.value),Name:'Comment',C:[1,.87,.34]})))
 continue
 }
 if(['highlight','line','strike'].includes(m.kind)){
 const turn=m.turn||0, W=turn%2?m.h:m.w,H=turn%2?m.w:m.h
 const point=(u,v)=>view.convertToPdfPoint(m.x+(turn===1?m.w-v:turn===2?m.w-u:turn===3?v:u),m.y+(turn===1?u:turn===2?m.h-v:turn===3?m.h-u:v))
 const tl=point(0,0),tr=point(W,0),bl=point(0,H),br=point(W,H),q=[...tl,...tr,...bl,...br]
 const xs=[tl[0],tr[0],bl[0],br[0]],ys=[tl[1],tr[1],bl[1],br[1]]
 const shade=parseInt(m.color.slice(1),16),c=target.context,subtype={highlight:'Highlight',line:'Underline',strike:'StrikeOut'}[m.kind]
 pg.node.addAnnot(c.register(c.obj({Type:'Annot',Subtype:subtype,Rect:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)],QuadPoints:q,C:m.kind==='highlight'?[1,.8,.13]:[(shade>>16)/255,((shade>>8)&255)/255,(shade&255)/255],CA:m.kind==='highlight'?.36:1,F:4})))
 continue
 }
 if(m.kind==='radio'){
 const field=target.getForm().createRadioGroup('HueKit_'+m.id),t=m.turn||0,W=t%2?m.h:m.w,H=t%2?m.w:m.h
 const point=(u,v)=>view.convertToPdfPoint(m.x+(t===1?m.w-v:t===2?m.w-u:t===3?v:u),m.y+(t===1?u:t===2?m.h-v:t===3?m.h-u:v))
 const box=Math.min(W/3,H)
 for(const [i,left] of [0,W-box].entries()){
 const [x0,y0]=point(left,0),[x1,y1]=point(left+box,H)
 field.addOptionToPage('Option '+(i+1),pg,{x:Math.min(x0,x1),y:Math.min(y0,y1),width:Math.abs(x1-x0),height:Math.abs(y1-y0),borderWidth:1})
 }continue
 }
 if(['formText','check','multi','dropdown'].includes(m.kind)){
 const [x,y]=view.convertToPdfPoint(m.x,m.y+m.h),[rx,ry]=view.convertToPdfPoint(m.x+m.w,m.y+m.h),[tx,ty]=view.convertToPdfPoint(m.x,m.y)
 const form=target.getForm(),name='HueKit_'+m.id, field=m.kind==='check'?form.createCheckBox(name):m.kind==='dropdown'?form.createDropdown(name):form.createTextField(name)
 if(m.kind==='multi')field.enableMultiline();if(m.kind==='dropdown')field.addOptions(m.value)
 field.addToPage(pg,{x,y,width:Math.hypot(rx-x,ry-y),height:Math.hypot(tx-x,ty-y),rotate:degrees(view.rotation),borderWidth:1});continue
 }if(m.kind==='link'){if(typeof m.url!=='string'&&!order.some(row=>row.id===m.url.page))continue;const [x0,y0]=view.convertToPdfPoint(m.x,m.y),[x1,y1]=view.convertToPdfPoint(m.x+m.w,m.y+m.h);const c=target.context;pg.node.addAnnot(c.register(c.obj({Type:'Annot',Subtype:'Link',Rect:[Math.min(x0,x1),Math.min(y0,y1),Math.max(x0,x1),Math.max(y0,y1)],Border:[0,0,0],...(typeof m.url==='string'?{A:{S:'URI',URI:PDFString.of(m.url)}}:{Dest:[output[order.findIndex(row=>row.id===m.url.page)].ref,'Fit']})})));continue}if(m.kind==='text'){
 textFont??=await target.embedFont(StandardFonts.Helvetica)
 let encoded=true;try{textFont.encodeText(m.text)}catch{encoded=false}
 if(encoded){
 const size=parseFloat(m.font),c=parseInt(m.color.slice(1),16),t=m.turn||0,scaleX=(t%2?m.h:m.w)/m.baseW,scaleY=(t%2?m.w:m.h)/m.baseH
 const point=(u,v)=>view.convertToPdfPoint(m.x+(t===1?m.w-v:t===2?m.w-u:t===3?v:u),m.y+(t===1?u:t===2?m.h-v:t===3?m.h-u:v))
 const u=2*scaleX,v=(size*.86+1)*scaleY,[x,y]=point(u,v),[rx,ry]=point(u+scaleX,v),[tx,ty]=point(u,v-scaleY)
 pg.pushOperators(pushGraphicsState(),concatTransformationMatrix(rx-x,ry-y,tx-x,ty-y,x,y))
 pg.drawText(m.text,{x:0,y:0,font:textFont,size,color:rgb((c>>16)/255,((c>>8)&255)/255,(c&255)/255)})
 pg.pushOperators(popGraphicsState());continue
 }}
 const tile=document.createElement('canvas'),s=Math.min(3,2400/Math.max(m.w,m.h));tile.width=Math.max(1,Math.ceil(m.w*s));tile.height=Math.max(1,Math.ceil(m.h*s));const c=tile.getContext('2d');c.scale(tile.width/m.w,tile.height/m.h);art(c,{...m,x:0,y:0});const pngBlob=await new Promise(res=>tile.toBlob(res,'image/png'));tile.width=tile.height=1;const image=await target.embedPng(new Uint8Array(await pngBlob.arrayBuffer()));const [x,y]=view.convertToPdfPoint(m.x,m.y+m.h),[rx,ry]=view.convertToPdfPoint(m.x+m.w,m.y+m.h),[tx,ty]=view.convertToPdfPoint(m.x,m.y);pg.drawImage(image,{x,y,width:Math.hypot(rx-x,ry-y),height:Math.hypot(tx-x,ty-y),rotate:degrees(view.rotation)})}}
 const data=await target.save();return new File([data],fname.replace(/\.pdf$/i,'')+'-edited.pdf',{type:'application/pdf'})}catch(e){say('Export failed: '+e.message);return null}finally{exporting=false;controls()}}
$('export').onclick=async()=>{const file=await exportFile();if(!file)return;const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);say('Edited copy downloaded. Your original is untouched.')}
const resultHost=document.createElement('span');$('export').after(resultHost);resultMenu=mountResultActions(resultHost,{source:'pdf-editor',mime:'application/pdf',enabled:()=>!!doc&&!opening&&!exporting,file:exportFile,status:say})

function pageChange(fn){if(opening||exporting||!vp)return;save();arm(null);selected=null;fn();return render()}
$('insert').onclick=()=>pageChange(()=>{pages.splice(num,0,{id:crypto.randomUUID(),index:0,angle:0});num++})
$('delete-page').onclick=()=>{if(pages.length>1&&confirm('Remove this page from the edited copy?'))pageChange(()=>{const [{id}]=pages.splice(num-1,1);marks=marks.filter(m=>m.page!==id);num=Math.min(num,pages.length)})}
for(const [id,d] of [['earlier',-1],['later',1]])$(id).onclick=()=>pageChange(()=>{const [row]=pages.splice(num-1,1);num+=d;pages.splice(num-1,0,row)})
$('rotate').onclick=()=>pageChange(()=>{active().angle=(active().angle+90)%360;marks=marks.map(m=>m.page===active().id?{...m,x:vp.height-m.y-m.h,y:m.x,w:m.h,h:m.w,turn:((m.turn||0)+1)%4}:m)})
document.getElementById("file").disabled=false

const textMenu=$('text-menu')
function closeTextMenu(restore=false){if(textMenu.hidden)return;textMenu.hidden=true;if(restore)$('marks').focus({preventScroll:true})}
$('marks').addEventListener('contextmenu',e=>{
 if(!vp||inline)return
 const [x,y]=pos(e),m=current().reverse().find(a=>x>=a.x&&x<=a.x+a.w&&y>=a.y&&y<=a.y+a.h)
 if(!m){closeTextMenu();return}
 e.preventDefault();arm(null);selected=m.id;paint()
 textMenu.hidden=false
 textMenu.style.left=limit(e.clientX,0,innerWidth-textMenu.offsetWidth-4)+'px'
 textMenu.style.top=limit(e.clientY,0,innerHeight-textMenu.offsetHeight-4)+'px'
 $('menu-delete').focus({preventScroll:true})
})
$('menu-delete').onclick=()=>{closeTextMenu(true);remove()}
document.addEventListener('pointerdown',e=>{if(!textMenu.contains(e.target))closeTextMenu()},true)
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!textMenu.hidden){e.preventDefault();closeTextMenu(true)}})
window.addEventListener('resize',()=>closeTextMenu())
$('change-file').onclick=()=>$('file').click()
$('close-file').onclick=async()=>{
 if(!doc||opening||exporting)return
 if((marks.length||bytes!==originalBytes)&&!confirm('Discard the changes and close this PDF?'))return
 closeTextMenu();if(inline)inline.finish(true);arm(null);renderId++;if(job)job.cancel()
 flow.reset();const old=docTask;docTask=null;doc=null;job=null;native.reset();bytes=originalBytes=null;renderedPage=null;vp=null;marks=[];pages=[];pics.clear();past=[];future=[];pending=null;selected=null
 $('studio').hidden=true;$('landing').hidden=false;$('file').focus();$('counter').textContent='– / –';$('scale').textContent='100%';say('');controls();workspace.sync();positionTools()
 if(old)await old.destroy()
}
controls()

const menus=[...document.querySelectorAll('.tool-drop')]
function closeTools(except,restore=false){for(const details of menus){if(details===except||!details.open)continue;details.open=false;if(restore)details.querySelector('summary').focus({preventScroll:true})}}
for(const d of menus){
 const summary=d.querySelector('summary')
 summary.addEventListener('click',e=>{if(summary.getAttribute('aria-disabled')==='true'){e.preventDefault();return}closeTools(d)})
 d.addEventListener('click',e=>{if(e.target.closest('button:not(:disabled)')){d.open=false;if(!document.querySelector('dialog[open]'))summary.focus({preventScroll:true})}})
}
document.addEventListener('pointerdown',e=>{if(!menus.some(m=>m.contains(e.target)))closeTools()})
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&menus.some(m=>m.open)){e.preventDefault();closeTools(null,true)}
 else if(e.key==='Escape'&&mode&&!inline&&!document.querySelector('dialog[open]')){arm(null);e.preventDefault()}
})
function updateStyle(){
 if(mode||inline||!vp)return
 const m=chosen();if(!m)return
 const ink=$('color').value,pt=limit(+$('size').value||18,5,96)
 if(['text','typed'].includes(m.kind)&&this.id==='size'){
  const previous=parseFloat(m.font.replace(/^italic /,''));if(pt===previous)return
  save();m.font=m.font.replace(/[0-9.]+px/,pt+'px');const c=ctx('marks');c.font=m.font
  const factor=pt/previous;m.baseW=Math.ceil(c.measureText(m.text).width)+6;m.baseH=pt*1.45
  m.w=Math.min(vp.width-m.x,m.w*factor);m.h=Math.min(vp.height-m.y,m.h*factor);paint()
 }else if(this.id==='color'&&ink!==m.color){save();m.color=ink;paint()}
}
$('color').addEventListener('change',updateStyle);$('size').addEventListener('change',updateStyle)
const styleHome=document.querySelector('.tool-strip');let displayedStyle=null
const workspace=createWorkspace({
 pageState:()=>({document:doc,rows:pages,index:num-1,scale:k}),
 jump(id,scroll=false){
  const next=pages.findIndex(row=>row.id===id)+1
  if(next<1)return
  flow.jump();num=next;selected=null;arm(null);render(scroll)
 },
 move(id,index){
  const from=pages.findIndex(row=>row.id===id)
  if(from<0||index<0||index>=pages.length||from===index)return
  return pageChange(()=>{
   const keep=active()?.id
   const [row]=pages.splice(from,1);pages.splice(index,0,row)
   num=pages.findIndex(p=>p.id===keep)+1
  })
 },
 pageView,render
})
const rootScroll=document.querySelector('.scroll')
const followBox=$('follow-pages')
const flow=continuousView({root:rootScroll,sheet:$('sheet'),model:()=>({on:followBox.checked,rows:pages,doc,zoom}),view:pageView,
 locked:()=>opening||exporting||!!(gesture||inline||region||$('native-input')),
 activate(i){if(!pages[i]||num===i+1)return;num=i+1;selected=null;renderedPage=null;native.clear();render(false,true)},
 drawMarks(c,id){for(const m of marks)if(m.page===id)art(c,m)},hasMarks:id=>marks.some(m=>m.page===id)
})
followBox.onchange=()=>{rootScroll.classList.toggle('following',followBox.checked);if(!followBox.checked)flow.reset(true);else if(doc&&vp){flow.jump();flow.sync(active(),vp,false)}render()}
function positionTools(){
 const popup=$('object-tools'),m=chosen(),style=$('style-tools')
 const show=!!(vp&&doc&&m&&m.page===active()?.id&&!mode&&!inline&&!opening&&!exporting)
 const mount=show?$('object-format'):styleHome
 if(style.parentElement!==mount){if(show)mount.append(style);else mount.prepend(style)}
 popup.hidden=!show
 if(!show){displayedStyle=null;return}
 if(displayedStyle!==m.id){displayedStyle=m.id;if(m.color)$('color').value=m.color;if(m.font)$('size').value=parseFloat(m.font.replace(/^italic /,''))}
 const page=$('marks').getBoundingClientRect(),scroll=document.querySelector('.scroll').getBoundingClientRect()
 const l=page.left+m.x*k,t=page.top+m.y*k,b=t+m.h*k
 if(l+m.w*k<scroll.left||l>scroll.right||b<Math.max(scroll.top,0)||t>Math.min(scroll.bottom,innerHeight)){popup.hidden=true;return}
 const left=limit(l,6,innerWidth-popup.offsetWidth-6),above=t-popup.offsetHeight-8
 const top=above>=Math.max(6,scroll.top)?above:Math.min(b+8,innerHeight-popup.offsetHeight-6)
 popup.style.left=left+'px';popup.style.top=Math.max(6,top)+'px'
}
$('duplicate-mark').onclick=()=>{
 const m=chosen();if(!m||!vp)return
 save();const clone={...m,id:crypto.randomUUID(),x:limit(m.x+12,0,vp.width-m.w),y:limit(m.y+12,0,vp.height-m.h)}
 marks.push(clone);selected=clone.id;paint()
}
document.addEventListener('scroll',positionTools,true)
window.addEventListener('resize',positionTools)
