import {payload,matrix,inks,render,contrastRatio} from './engine.js'
import {buildSheet,stampPdf,STAMP_LIMIT} from './pdf.js'
import { mountResultActions } from '../../shared/workflow-results.js'
import {bindDropzone} from '../../shared/dropzone.js'
const $=s=>document.querySelector(s), form=$('#qr-form'),canvas=$('#qr-output'),status=$('#status'),png=$('#png'),svg=$('#svg'),copyPng=$('#copy-png'),customWrap=$('#custom-ink-wrap'),contrastHint=$('#contrast-hint')
const pdfForm=$('#pdf-form'),pdfBtn=$('#pdf-download'),pdfStatus=$('#pdf-status'),stampInput=$('#stamp-file'),stampInfo=$('#stamp-info')
let current=null,timer,pngFile=null,pngBlob=null,copyTimer
// PDF output state. A generation counter invalidates cached PDFs whenever the code, settings or source PDF change.
let currentInk=null,qrGen=0,stampFile=null,stampGen=0,pdfCache=null,pdfBusy=false
const resultHost=document.createElement('div');png.parentElement.after(resultHost)
const resultActions=mountResultActions(resultHost,{source:'qr-code-generator',file:()=>pngFile,status:s=>{status.textContent=s},layout:'shelf',maxPills:3})
const pdfMode=()=>pdfForm.elements.pdfMode.value
const pdfReady=()=>!!current&&!pdfBusy&&(pdfMode()==='sheet'||!!stampFile)
const pdfKey=()=>JSON.stringify([qrGen,stampGen,...new FormData(pdfForm).entries()])
function say(msg,warn=false){pdfStatus.textContent=msg;pdfStatus.classList.toggle('warn',warn)}
async function makePdf(){
  const key=pdfKey();if(pdfCache?.key===key)return pdfCache.file
  const output=current,ink=currentInk,opts=Object.fromEntries(new FormData(pdfForm))
  let file,msg
  if(opts.pdfMode==='stamp'){
    const r=await stampPdf(stampFile,{output,ink,position:opts.position,size:opts.size,pages:opts.pages});file=r.file
    msg='Code added to '+(r.pages===1?'1 page':r.pages+' pages')+' of '+r.total+'.'
  }else{
    file=await buildSheet({output,ink,layout:opts.layout,paper:opts.paper,caption:opts.caption||''})
    const n={single:1,'2x3':6,'3x4':12,'4x5':20}[opts.layout]||1
    msg=(n===1?'One large code':n+' codes')+' on '+(opts.paper==='letter'?'US Letter':'A4')+'.'
  }
  if(output!==current||key!==pdfKey())throw Error('Settings changed while preparing the PDF. Try again.')
  pdfCache={key,file};say(msg);return file
}
function syncPdf(){
  for(const el of pdfForm.querySelectorAll('[data-pdf]'))el.hidden=el.dataset.pdf!==pdfMode()
  pdfBtn.disabled=!pdfReady()
  if(pdfBusy)return
  if(!current)say('Create a code above to make a PDF.')
  else if(pdfMode()==='stamp'&&!stampFile)say('Choose the PDF to add your code to.')
  else if(!pdfCache||pdfCache.key!==pdfKey())say('')
  pdfActions?.refresh()
}
function setPdfBusy(b){pdfBusy=b;pdfBtn.disabled=!pdfReady();pdfBtn.setAttribute('aria-busy',String(b))}
const pdfActions=mountResultActions($('#pdf-handoff'),{source:'qr-code-generator',mime:'application/pdf',enabled:pdfReady,file:makePdf,status:s=>say(s),busy:setPdfBusy,layout:'shelf',maxPills:3,title:'Open PDF in another tool'})
function resetLink(a){if(a.hasAttribute('href'))URL.revokeObjectURL(a.href);a.removeAttribute('href');a.setAttribute('aria-disabled','true')}
function setLink(a,blob){resetLink(a);if(!blob)return;a.href=URL.createObjectURL(blob);a.setAttribute('aria-disabled','false')}
function reset(message){current=null;qrGen++;pngFile=null;pngBlob=null;copyPng.disabled=true;resultActions.refresh();resetLink(png);resetLink(svg);canvas.hidden=true;canvas.width=canvas.height=1;$('#empty').hidden=false;status.textContent=message;syncPdf()}
function resolveInk(data){
  if(data.ink!=='Custom'){contrastHint.textContent='';contrastHint.classList.remove('warn');return inks[data.ink]}
  const hex=(data.customInkHex||data.customInk||'').trim()
  const ratio=contrastRatio(hex)
  if(!ratio){contrastHint.textContent='Enter a 6-digit hex color like #38358d.';contrastHint.classList.add('warn');return hex}
  const label=ratio.toFixed(1)+':1'
  if(ratio<4.5){contrastHint.textContent='Contrast '+label+' · Too light to scan reliably. Pick a darker color (4.5:1+ required).';contrastHint.classList.add('warn')}
  else if(ratio<7){contrastHint.textContent='Contrast '+label+' · Scannable, though 7:1+ is best for print.';contrastHint.classList.remove('warn')}
  else{contrastHint.textContent='Contrast '+label+' · High contrast.';contrastHint.classList.remove('warn')}
  return hex
}
function update(){
  const data=Object.fromEntries(new FormData(form));data.hidden=form.elements.hidden.checked
  try{
    const ink=resolveInk(data)
    const content=payload(data)
    if(!content){reset('Enter your content to see a code.');return}
    const output=render(matrix(content,data.ecc),ink)
    const {size,scale,lines}=output;canvas.width=canvas.height=size
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,size,size);ctx.fillStyle=ink
    for(const [x,y,w] of lines)ctx.fillRect(x*scale,y*scale,w*scale,scale)
    current=output;currentInk=ink;qrGen++;canvas.hidden=false;$('#empty').hidden=true;syncPdf()
    status.textContent='Ready to scan · '+size+' × '+size+' px';setLink(svg,new Blob([output.svg],{type:'image/svg+xml'}));canvas.toBlob(blob=>{if(current===output){setLink(png,blob);pngBlob=blob||null;copyPng.disabled=!blob;pngFile=blob?new File([blob],'huekit-qr.png',{type:'image/png'}):null;resultActions.refresh()}},'image/png')
  }catch(e){reset(e instanceof Error?e.message:'This content does not fit. Try shortening it.')}
}
function refresh(e){
  clearTimeout(timer)
  if(e?.target===form.elements.customInk)form.elements.customInkHex.value=form.elements.customInk.value
  else if(e?.target===form.elements.customInkHex&&/^#[0-9a-f]{6}$/i.test(form.elements.customInkHex.value.trim()))form.elements.customInk.value=form.elements.customInkHex.value.trim()
  document.querySelectorAll('[data-kind]').forEach(el=>{el.hidden=el.dataset.kind!==form.elements.kind.value})
  $('#password-label').hidden=form.elements.security.value==='nopass'
  customWrap.hidden=form.elements.ink.value!=='Custom'
  reset('Preparing preview…');timer=setTimeout(update,160)
}
const COPY_SVG='<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'
const CHECK_SVG='<path d="M20 6 9 17l-5-5"/>'
copyPng.addEventListener('click',async()=>{
  if(!pngBlob)return
  if(!navigator.clipboard?.write||typeof ClipboardItem==='undefined'){status.textContent='Copying images is not supported in this browser. Use Download PNG instead.';return}
  try{
    await navigator.clipboard.write([new ClipboardItem({'image/png':pngBlob})])
    status.textContent='PNG copied to clipboard.'
    clearTimeout(copyTimer)
    copyPng.querySelector('.copy-ico').innerHTML=CHECK_SVG
    copyPng.querySelector('span').textContent='Copied!'
    copyTimer=setTimeout(()=>{copyPng.querySelector('.copy-ico').innerHTML=COPY_SVG;copyPng.querySelector('span').textContent='Copy PNG'},1800)
  }
  catch{status.textContent='Could not copy PNG to clipboard. Use Download PNG instead.'}
})
form.addEventListener('submit',e=>e.preventDefault());form.addEventListener('input',refresh);/* input already covers text, selects and checkboxes. A redundant change on text blur would invalidate a prepared download during the user's click. */
function chooseStamp(file){
  if(!file)return
  const isPdf=file.type==='application/pdf'||(!file.type&&/\.pdf$/i.test(file.name))
  if(!isPdf){clearStamp();syncPdf();say('Choose a PDF file.',true);return}
  if(!file.size||file.size>STAMP_LIMIT){clearStamp();syncPdf();say('Choose a PDF up to 100 MB.',true);return}
  stampFile=file;stampGen++;stampInfo.textContent=file.name+' · '+(file.size<1048576?Math.max(1,Math.round(file.size/1024))+' KB':(file.size/1048576).toFixed(1)+' MB');syncPdf()
}
function clearStamp(){stampFile=null;stampGen++;stampInput.value='';stampInfo.textContent='Up to 100 MB. Your original stays unchanged.'}
stampInput.addEventListener('change',()=>{const f=stampInput.files[0];stampInput.value='';chooseStamp(f)})
bindDropzone($('#stamp-drop'),files=>{if(files.length>1){clearStamp();syncPdf();say('Choose one PDF at a time.',true);return}chooseStamp(files[0])},{disabled:()=>pdfBusy})
pdfForm.addEventListener('input',e=>{if(e.target!==stampInput)syncPdf()})
pdfForm.addEventListener('submit',async e=>{
  e.preventDefault();if(!pdfReady())return
  setPdfBusy(true);say(pdfMode()==='stamp'?'Adding your code to the PDF…':'Preparing printable sheet…')
  try{
    const file=await makePdf(),url=URL.createObjectURL(file),a=document.createElement('a')
    a.href=url;a.download=file.name;a.hidden=true;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)
    say(pdfStatus.textContent.replace(/ Downloaded\.$/,'')+' Downloaded.')
  }catch(err){say(err?.message||'Could not create the PDF.',true)}
  finally{setPdfBusy(false);pdfActions.refresh()}
})
window.addEventListener('pagehide',()=>{clearTimeout(timer);form.reset();pdfForm.reset();clearStamp();pdfCache=null;reset('Enter your content to see a code.')})
window.addEventListener('pageshow',refresh);refresh()
document.querySelector("#qr-license").href=new URL("./vendor/NOTICE.txt",import.meta.url).href
