import {payload,matrix,inks,render} from './engine.js'
import { mountResultActions } from '../../shared/workflow-results.js'
const $=s=>document.querySelector(s), form=$('#qr-form'),canvas=$('#qr-output'),status=$('#status'),png=$('#png'),svg=$('#svg')
let current=null,timer,pngFile=null
const resultHost=document.createElement('span');png.parentElement.append(resultHost)
const resultActions=mountResultActions(resultHost,{source:'qr-code-generator',file:()=>pngFile,status:s=>{status.textContent=s}})
function resetLink(a){if(a.hasAttribute('href'))URL.revokeObjectURL(a.href);a.removeAttribute('href');a.setAttribute('aria-disabled','true')}
function setLink(a,blob){resetLink(a);if(!blob)return;a.href=URL.createObjectURL(blob);a.setAttribute('aria-disabled','false')}
function reset(message){current=null;pngFile=null;resultActions.refresh();resetLink(png);resetLink(svg);canvas.hidden=true;canvas.width=canvas.height=1;$('#empty').hidden=false;status.textContent=message}
function update(){
  const data=Object.fromEntries(new FormData(form));data.hidden=form.elements.hidden.checked
  try{
    const content=payload(data)
    if(!content){reset('Enter your content to see a code.');return}
    const ink=inks[data.ink],output=render(matrix(content,data.ecc),ink)
    const {size,scale,lines}=output;canvas.width=canvas.height=size
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,size,size);ctx.fillStyle=ink
    for(const [x,y,w] of lines)ctx.fillRect(x*scale,y*scale,w*scale,scale)
    current=output;canvas.hidden=false;$('#empty').hidden=true
    status.textContent='Ready to scan · '+size+' × '+size+' px';setLink(svg,new Blob([output.svg],{type:'image/svg+xml'}));canvas.toBlob(blob=>{if(current===output){setLink(png,blob);pngFile=blob?new File([blob],'huekit-qr.png',{type:'image/png'}):null;resultActions.refresh()}},'image/png')
  }catch(e){reset(e instanceof Error?e.message:'This content does not fit. Try shortening it.')}
}
function refresh(){
  clearTimeout(timer)
  document.querySelectorAll('[data-kind]').forEach(el=>{el.hidden=el.dataset.kind!==form.elements.kind.value})
  $('#password-label').hidden=form.elements.security.value==='nopass'
  reset('Preparing preview…');timer=setTimeout(update,160)
}
form.addEventListener('submit',e=>e.preventDefault());form.addEventListener('input',refresh);/* input already covers text, selects and checkboxes. A redundant change on text blur would invalidate a prepared download during the user's click. */
window.addEventListener('pagehide',()=>{clearTimeout(timer);form.reset();reset('Enter your content to see a code.')})
window.addEventListener('pageshow',refresh);refresh()
document.querySelector("#qr-license").href=new URL("./vendor/NOTICE.txt",import.meta.url).href
