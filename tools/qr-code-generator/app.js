import {payload,matrix,inks,render} from './engine.js'
const $=s=>document.querySelector(s), form=$('#qr-form'),canvas=$('#qr-output'),status=$('#status'),png=$('#png'),svg=$('#svg')
let current=null,timer
function reset(message){current=null;png.disabled=svg.disabled=true;canvas.hidden=true;canvas.width=canvas.height=1;$('#empty').hidden=false;status.textContent=message}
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
    status.textContent='Ready to scan · '+size+' × '+size+' px';png.disabled=svg.disabled=false
  }catch(e){reset(e instanceof Error?e.message:'This content does not fit. Try shortening it.')}
}
function refresh(){
  clearTimeout(timer)
  document.querySelectorAll('[data-kind]').forEach(el=>{el.hidden=el.dataset.kind!==form.elements.kind.value})
  $('#password-label').hidden=form.elements.security.value==='nopass'
  reset('Preparing preview…');timer=setTimeout(update,160)
}
function download(blob,extension){if(!blob)return;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='huekit-qr.'+extension;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
png.onclick=()=>{if(current)canvas.toBlob(b=>download(b,'png'),'image/png')}
svg.onclick=()=>{if(current)download(new Blob([current.svg],{type:'image/svg+xml'}),'svg')}
form.addEventListener('submit',e=>e.preventDefault());form.addEventListener('input',refresh);form.addEventListener('change',refresh)
window.addEventListener('pagehide',()=>{clearTimeout(timer);form.reset();reset('Enter your content to see a code.')})
window.addEventListener('pageshow',refresh);refresh()
document.querySelector("#qr-license").href=new URL("./vendor/NOTICE.txt",import.meta.url).href
