import {payload,matrix,inks,render,contrastRatio} from './engine.js'
import { mountResultActions } from '../../shared/workflow-results.js'
const $=s=>document.querySelector(s), form=$('#qr-form'),canvas=$('#qr-output'),status=$('#status'),png=$('#png'),svg=$('#svg'),copyPng=$('#copy-png'),customWrap=$('#custom-ink-wrap'),contrastHint=$('#contrast-hint')
let current=null,timer,pngFile=null,pngBlob=null,copyTimer
const resultHost=document.createElement('div');png.parentElement.after(resultHost)
const resultActions=mountResultActions(resultHost,{source:'qr-code-generator',file:()=>pngFile,status:s=>{status.textContent=s},layout:'shelf',maxPills:3})
function resetLink(a){if(a.hasAttribute('href'))URL.revokeObjectURL(a.href);a.removeAttribute('href');a.setAttribute('aria-disabled','true')}
function setLink(a,blob){resetLink(a);if(!blob)return;a.href=URL.createObjectURL(blob);a.setAttribute('aria-disabled','false')}
function reset(message){current=null;pngFile=null;pngBlob=null;copyPng.disabled=true;resultActions.refresh();resetLink(png);resetLink(svg);canvas.hidden=true;canvas.width=canvas.height=1;$('#empty').hidden=false;status.textContent=message}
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
    current=output;canvas.hidden=false;$('#empty').hidden=true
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
window.addEventListener('pagehide',()=>{clearTimeout(timer);form.reset();reset('Enter your content to see a code.')})
window.addEventListener('pageshow',refresh);refresh()
document.querySelector("#qr-license").href=new URL("./vendor/NOTICE.txt",import.meta.url).href
