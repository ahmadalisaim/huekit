import {mountResultActions} from './shared/workflow-results.js'
import {registerWorkflowReceiver} from './shared/workflow.js'
import '@fontsource-variable/manrope'
import {Maximize,Minimize,Printer} from 'lucide'
import {createIcons, CircleHelp,Moon,Sun,Upload,FileText,X,ChevronLeft,ChevronRight,SlidersHorizontal,RotateCcw,Pipette,ArrowLeftRight,Files,ChevronDown,Download,ShieldCheck} from 'lucide'
import * as pdf from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {PDFDocument,rgb} from 'pdf-lib'
import {createEditor} from './recolor.js'
pdf.GlobalWorkerOptions.workerSrc=worker
const $=id=>document.getElementById(id)
const icons={Maximize,Minimize,CircleHelp,Moon,Sun,Upload,FileText,X,ChevronLeft,ChevronRight,SlidersHorizontal,RotateCcw,Pipette,ArrowLeftRight,Files,ChevronDown,Download,ShieldCheck}
function theme(dark){
 document.documentElement.classList.toggle('dark',dark)
 document.body.classList.toggle('dark',dark)
 $('theme').setAttribute('aria-label',dark?'Switch to light mode':'Switch to dark mode')
 $('theme').innerHTML='<i data-lucide="'+(dark?'sun':'moon')+'"></i>'
 createIcons({icons:{...icons,Printer}})
}
const savedTheme=()=>{try{return localStorage.getItem('theme')==='dark'}catch{return false}}
theme(savedTheme())
window.addEventListener('storage',e=>{if(e.key==='theme'||e.key===null)theme(savedTheme())})
window.addEventListener('pageshow',()=>theme(savedTheme()))
$('theme').onclick=()=>{theme(!document.body.classList.contains('dark'));try{localStorage.setItem('theme',document.body.classList.contains('dark')?'dark':'')}catch{}}
const dialog=document.querySelector('dialog')
function explain(title,body){
 dialog.querySelector('h2').textContent=title
 dialog.querySelector('p').textContent=body
 dialog.showModal()
}
dialog.querySelector('button').onclick=()=>dialog.close()
$('help').onclick=()=>explain('How it works',`1. Choose a PDF or try the sample.

2. Click the preview to pick the original color. Choose a new color using the swatch or type a hex code.

3. Enable Text only to recolor matching text while keeping images, shapes and backgrounds unchanged. Select the pages to change, then download or print.

Print uses the same edits as Download PDF. Choose which pages to print in the print dialog.

Existing text stays selectable in the download. Vector graphics stay sharp at any zoom. Scanned text remains an image. Some special colors, gradients and image formats may stay unchanged.`)
$('info').onclick=()=>explain('Color tolerance','At 0%, only exact matches change. Increase the slider to include nearby shades. At 100%, all supported colors are replaced.')
let timer
function notice(msg){
 clearTimeout(timer)
 $('message').textContent=msg
 $('message').hidden=false
 timer=setTimeout(()=>$('message').hidden=true,4000)
}
let doc,task,bytes,page=1,source,original=false,busy=false
const canvas=$('preview'),ctx=canvas.getContext('2d')
function selected(n){
 if($('scope').selectedIndex===0)return true
 if($('scope').selectedIndex===1)return n===page
 let hit=false
 for(const part of $('ranges').value.split(',')){
  const match=part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/)
  if(!match)return null
  const start=+match[1],end=+(match[2]||start)
  if(start<1||start>end||end>doc.numPages)return null
  if(n>=start&&n<=end)hit=true
 }
 return hit
}
const color=id=>$(id).value.slice(1).match(/../g).map(x=>parseInt(x,16))
const editor=()=>createEditor(color('a'),color('b'),Number($('tol').value),{textOnly:$('textOnly').checked})
let previewTimer, generation=0, cachedSource, cachedKey, cachedPixels
function updatePreview(apply){
 const version=++generation
 clearTimeout(previewTimer)
 if(cachedSource!==source){
  cachedSource=source;cachedKey=null;cachedPixels=null
  if(source)ctx.putImageData(source,0,0)
 }
 if(!source)return
 if(!apply){ctx.putImageData(source,0,0);return}
 const key=[$('a').value,$('b').value,$('tol').value,$('textOnly').checked].join()
 if(key===cachedKey){ctx.putImageData(cachedPixels,0,0);return}
 const n=page
 previewTimer=setTimeout(async()=>{
  let preview
  try{
   const copy=await PDFDocument.load(bytes,{updateMetadata:false})
   if(version!==generation)return
   let pixels=source
   if(await editor().apply(copy.getPage(n-1))){
    if(version!==generation)return
    const data=await copy.save({updateFieldAppearances:false})
    if(version!==generation)return
    preview=pdf.getDocument({data,isEvalSupported:false})
    pixels=(await render(await preview.promise,n,1.8)).pixels
   }
   if(version!==generation)return
   cachedKey=key;cachedPixels=pixels
   ctx.putImageData(pixels,0,0)
  }catch(error){
   if(version!==generation)return
   console.error(error)
   ctx.putImageData(source,0,0)
   notice('Preview unavailable. Showing the original page.')
  }finally{preview?.destroy()}
 },150)
}
let resultMenu;
function refresh(){
 $('from').value=$('a').value.toUpperCase()
 $('to').value=$('b').value.toUpperCase()
 $('amount').value=$('tol').value+'%'
 $('tol').style.setProperty('--progress',$('amount').value)
 $('ranges').hidden=$('scope').selectedIndex!==2
 $('original').textContent=original?'Show result':'Show original'
 const apply=doc&&selected(page)
 $('ranges').setAttribute('aria-invalid',apply===null)
 $('print').disabled=$('download').disabled=!doc||busy||apply===null
 if(printJob && printJob.key!==printKey())clearPrint()
 updatePreview(!original&&apply)
 resultMenu?.refresh()
}
for(const id of ['a','b','tol','scope','ranges','textOnly'])$(id).oninput=()=>{original=false;refresh()}
for(const [id,key] of [['from','a'],['to','b']]){
 $(id).oninput=()=>{
 const hex=$(id).value.replace(/^#/,'')
 if(/^[a-f0-9]{6}$/i.test(hex)){$(key).value='#'+hex;original=false;refresh()}
 }
 $(id).onblur=refresh
}
$('swap').onclick=()=>{const temp=$('a').value;$('a').value=$('b').value;$('b').value=temp;original=false;refresh()}
$('reset').onclick=()=>{
 $('textOnly').checked=false
 $('a').value='#000000';$('b').value='#7047eb';$('tol').value=10
 $('scope').selectedIndex=0;$('ranges').value='';original=false;refresh()
}
$('original').onclick=()=>{original=!original;refresh()}
$('pick').onclick=()=>{if(doc){original=true;refresh();notice('Click a color on the page to replace it.')}else notice('Choose a PDF first to sample a color.')}
const frame=canvas.parentElement
const layer=document.createElement('div')
layer.className='textLayer'
frame.append(layer)
let textLayer
function fitLayer(){
 const rect=canvas.getBoundingClientRect(), parent=frame.getBoundingClientRect()
 layer.style.left=(rect.left-parent.left)+'px'
 layer.style.top=(rect.top-parent.top)+'px'
 layer.style.setProperty('--total-scale-factor',rect.width/layer.dataset.pageWidth)
}
new ResizeObserver(fitLayer).observe(canvas)
const viewer=$('viewer'), fullscreen=$('fullscreen')
function setExpanded(expanded){
 viewer.classList.toggle('expanded',expanded)
 fullscreen.title=expanded?'Exit fullscreen':'Fullscreen preview'
 fullscreen.setAttribute('aria-label',fullscreen.title)
 for(const el of document.querySelectorAll('header, aside, #empty'))el.inert=expanded
 requestAnimationFrame(fitLayer)
}
fullscreen.onclick=async()=>{
 if(document.fullscreenElement===viewer){
  await document.exitFullscreen()
 }else if(viewer.classList.contains('expanded')){
  setExpanded(false)
 }else{
  // Keep the viewport-sized preview on devices without native fullscreen.
  setExpanded(true)
  if(document.fullscreenEnabled){
   try{await viewer.requestFullscreen()}catch{setExpanded(true)}
  }
 }
}
document.addEventListener('fullscreenchange',()=>setExpanded(document.fullscreenElement===viewer))
document.addEventListener('keydown',event=>{
 if(!viewer.classList.contains('expanded')||event.altKey||event.metaKey||event.ctrlKey)return
 if(event.key==='Escape'&&!document.fullscreenElement)setExpanded(false)
 if(event.key==='ArrowLeft')$('prev').click()
 if(event.key==='ArrowRight')$('next').click()
})
async function showText(document,n){
 textLayer?.cancel()
 layer.replaceChildren()
 const p=await document.getPage(n)
 if(doc!==document||page!==n)return
 const viewport=p.getViewport({scale:1})
 layer.dataset.pageWidth=viewport.width/viewport.userUnit
 fitLayer()
 textLayer=new pdf.TextLayer({container:layer,viewport,textContentSource:p.streamTextContent()})
 await textLayer.render()
}
frame.onclick=e=>{
 if(!window.getSelection().isCollapsed)return
 const rect=canvas.getBoundingClientRect()
 if(e.clientX<rect.left||e.clientX>=rect.right||e.clientY<rect.top||e.clientY>=rect.bottom)return
 const x=Math.floor((e.clientX-rect.left)*canvas.width/rect.width)
 const y=Math.floor((e.clientY-rect.top)*canvas.height/rect.height)
 const i=4*(x+y*canvas.width)
 $('a').value='#'+Array.from(source.data.slice(i,i+3),v=>v.toString(16).padStart(2,'0')).join('')
 original=false;refresh()
}
async function render(document,n,scale){
 const p=await document.getPage(n)
 const {width,height}=p.getViewport({scale:1})
 const viewport=p.getViewport({scale:Math.min(scale,Math.sqrt(15000000/(width*height)),8000/Math.max(width,height))})
 const c=window.document.createElement('canvas')
 c.width=Math.ceil(viewport.width);c.height=Math.ceil(viewport.height)
 const context=c.getContext('2d',{willReadFrequently:true})
 await p.render({canvasContext:context,viewport}).promise
 const pixels=context.getImageData(0,0,c.width,c.height)
 p.cleanup()
 return {c,context,pixels,width,height}
}
function display(n,pixels){
 page=n;source=pixels;original=false
 canvas.width=pixels.width;canvas.height=pixels.height
 canvas.style.setProperty('--page-ratio',pixels.width/pixels.height)
 $('counter').textContent=page+' / '+doc.numPages
 $('prev').disabled=page===1;$('next').disabled=page===doc.numPages
 $('viewer').hidden=false;$('empty').hidden=true
 showText(doc,n).catch(error=>{if(error.name!=='AbortException')console.warn(error)})
 refresh()
}
async function run(work){
 if(busy)return
 busy=true;document.querySelector('.layout').inert=true
 $('print').disabled=$('download').disabled=true
 try{await work()}catch(e){
 console.error(e)
 explain('Unable to process PDF',e.name==='PasswordException'?'Please choose an unlocked PDF.':'Check that the file is a valid, unlocked PDF and try again.')
 }finally{
 busy=false;document.querySelector('.layout').inert=false
 $('download').querySelector('span').textContent='Download PDF'
 refresh()
 }
}
function load(file){
 if(!file)return
 return run(async()=>{
 const data=new Uint8Array(await file.arrayBuffer())
 const pending=pdf.getDocument({data:data.slice(),isEvalSupported:false})
 let first
 try{
  const next=await pending.promise
  first=await render(next,1,1.8)
  clearPrint()
  task?.destroy();task=pending;doc=next;bytes=data
 }catch(error){pending.destroy();throw error}
 $('filename').textContent=file.name
 display(1,first.pixels)
 })
}
$('upload').onclick=()=>$('file').click()
$('file').onchange=e=>{load(e.target.files[0]);e.target.value=''}
$('close').onclick=()=>{
 clearPrint()
 textLayer?.cancel()
 layer.replaceChildren()
 task.destroy();task=doc=bytes=source=null
 $('viewer').hidden=true;$('empty').hidden=false
 $('ranges').value='';$('scope').selectedIndex=0;refresh()
}
for(const [id,delta] of [['prev',-1],['next',1]])$(id).onclick=()=>run(async()=>{
 const n=page+delta
 display(n,(await render(doc,n,1.8)).pixels)
})
document.ondragover=e=>{e.preventDefault();$('drop').classList.add('over')}
document.ondragleave=e=>{if(!e.relatedTarget)$('drop').classList.remove('over')}
document.ondrop=e=>{e.preventDefault();$('drop').classList.remove('over');load(e.dataTransfer.files[0])}
$('sample').onclick=async()=>{
 const sample=await PDFDocument.create()
 for(const [i,title] of ['Color study','Typography','Composition'].entries()){
 const p=sample.addPage([480,610])
 const black=rgb(0,0,0),purple=rgb(.44,.28,.92),coral=rgb(1,.44,.38)
 p.drawText('HuePDF    /    DESIGN NOTES                                      0'+(i+1),{x:34,y:562,size:13})
 p.drawRectangle({x:34,y:535,width:410,height:2})
 p.drawText(title,{x:30,y:460,size:58})
 p.drawText('A collection of shapes, shades and ideas.',{x:34,y:426,size:17})
 for(let j=0;j<6;j++){
 const x=104+j%3*136,y=j<3?318:182
 const color=[black,coral,purple][(i+j+Math.floor(j/3))%3]
 if((i+j)%2)p.drawCircle({x,y,size:68,color})
 else p.drawRectangle({x:x-68,y:y-68,width:136,height:136,color})
 }
 p.drawText('STUDIO SERIES     /     VOL. 01',{x:34,y:48,size:13})
 }
 load(new File([await sample.save()],'Color studies.pdf'))
}
async function preparePDF(){
 const output=await PDFDocument.load(bytes,{updateMetadata:false})
 const edit=editor()
 let changes=0
 for(let n=1;n<=doc.numPages;n++){
  if(!selected(n))continue
  $('download').querySelector('span').textContent='Preparing '+n+' / '+doc.numPages
  if(await edit.apply(output.getPage(n-1)))changes++
 }
 const data=changes?await output.save({updateFieldAppearances:false}):bytes
 return {blob:new Blob([data],{type:'application/pdf'}),changes,skipped:edit.skipped}
}
async function exportFile(){let result=null;await run(async()=>{
 const {blob,changes,skipped}=await preparePDF()
 if(!changes){notice('No matching editable colors found. Try another color or increase tolerance.');return}
 result=new File([blob],$('filename').textContent.replace(/\.pdf$/i,'')+'-recolored.pdf',{type:'application/pdf'});notice('Updated '+changes+(changes===1?' page':' pages')+'.'+(skipped?' Some content was left unchanged.':''))
 });return result}
$('download').onclick=async()=>{const file=await exportFile();if(!file)return;const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}
const resultHost=document.createElement('span');$('download').after(resultHost);resultMenu=mountResultActions(resultHost,{source:'hue-pdf',mime:'application/pdf',enabled:()=>!!doc&&!busy&&!$('download').disabled,file:exportFile,status:notice})

// Keep the native PDF available for the print dialog and mobile PDF viewers.
let printJob
function printKey(){
 return JSON.stringify([page,$('scope').value,$('ranges').value,$('a').value,$('b').value,$('tol').value,$('textOnly').checked])
}
function clearPrint(){
 if(!printJob)return
 printJob.frame.remove()
 URL.revokeObjectURL(printJob.url)
 printJob=null
 $('openPrint').removeAttribute('href')
 $('printHelp').hidden=true
}
$('print').onclick=()=>run(async()=>{
 clearPrint()
 const {blob,changes,skipped}=await preparePDF()
 const url=URL.createObjectURL(blob)
 const frame=document.createElement('iframe')
 printJob={url,frame,key:printKey()}
 $('openPrint').href=url
 const help=$('printHelp')
 const status=help.querySelector('span')
 const warning=!changes?'No matching colors. The PDF is unchanged. ':skipped?'Some content was left unchanged. ':''
 status.textContent=warning+'Print dialog didn’t open?'
 help.hidden=false
 function fallback(){status.textContent=warning+'To print on this device,'}
 if(navigator.pdfViewerEnabled===false){fallback();return}
 frame.title='PDF for printing'
 frame.tabIndex=-1
 frame.style.cssText='position:fixed;left:-10000px;top:0;width:800px;height:1000px;border:0'
 frame.onload=()=>{
  if(printJob?.frame!==frame)return
  try{frame.contentWindow.print()}catch{fallback()}
 }
 frame.onerror=fallback
 frame.src=url
 document.body.append(frame)
})

registerWorkflowReceiver('hue-pdf',()=>!doc&&!busy,async file=>{await load(file);return !!doc&&!busy})
