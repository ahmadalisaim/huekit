import { PDFDocument, PDFName, PDFDict } from 'pdf-lib'
const $ = id => document.getElementById(id)
const entries = []
let busy = false, drag = null, serial = 0
const pages = () => entries.reduce((n,x)=>n+x.pages,0)
const bytes = () => entries.reduce((n,x)=>n+x.file.size,0)
function move(id, offset) {
  if(busy) return
  const i=entries.findIndex(x=>x.id===id), j=i+offset
  if(i<0||j<0||j>=entries.length)return
  entries.splice(j,0,entries.splice(i,1)[0]);render()
  $('status').textContent='Moved '+entries[j].file.name+' to position '+(j+1)+'.'
}
function render(){
  $('files').disabled=busy; $('merge').disabled=busy||!entries.length
  $('list').replaceChildren()
  $('count').textContent=entries.length ? entries.length+' file'+(entries.length===1?'':'s')+' · '+pages()+' page'+(pages()===1?'':'s')+' in your PDF' : 'No files yet.'
  for(const [i,e] of entries.entries()){
    const li=document.createElement('li'), name=document.createElement('span'), info=document.createElement('small'), actions=document.createElement('div')
    name.className='name';name.textContent=(i+1)+'. '+e.file.name;info.textContent=e.pages+' page'+(e.pages===1?'':'s');name.append(info)
    actions.className='moves';li.draggable=!busy
    li.ondragstart=ev=>{drag=e.id;ev.dataTransfer.effectAllowed='move';ev.dataTransfer.setData('text/plain',String(e.id))}
    li.ondragover=ev=>{if(drag!==null){ev.preventDefault();li.classList.add('over')}}
    li.ondragleave=()=>li.classList.remove('over');li.ondragend=()=>{drag=null;li.classList.remove('over')}
    li.ondrop=ev=>{if(drag!==null){ev.preventDefault();const from=entries.findIndex(x=>x.id===drag);if(from>=0)move(drag,i-from);drag=null}}
    for(const [action,label,off] of [['up','↑',i===0],['down','↓',i===entries.length-1],['remove','Remove',false]]){
      const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=busy||off
      b.id='act-'+e.id+'-'+action;b.setAttribute('aria-label',(action==='remove'?'Remove':'Move '+action)+' '+e.file.name)
      b.onclick=()=>{if(action==='remove'){entries.splice(i,1);render();$('status').textContent='Removed '+e.file.name+'.';(document.querySelector('#list button:not(:disabled)')||$('files')).focus()}else{move(e.id,action==='up'?-1:1);const next=document.getElementById(b.id);(next.disabled?document.getElementById('act-'+e.id+'-'+(action==='up'?'down':'up')):next).focus()}}
      actions.append(b)
    }
    li.append(name,actions);$('list').append(li)
  }
}
async function inspect(file){
  if(!file.size) throw Error('This file is empty.')
  const head=new Uint8Array(await file.slice(0,1024).arrayBuffer())
  const sig=String.fromCharCode(...head)
  if(sig.includes('%PDF-')){
    const pdf=await PDFDocument.load(await file.arrayBuffer());const n=PDFName.of
    if(pdf.context.enumerateIndirectObjects().some(([,x])=> x instanceof PDFDict && (x.get(n('ByteRange'))||String(x.get(n('Type')))==='/Sig')))throw Error('Use an unsigned copy of this PDF.')
    if(!pdf.getPageCount())throw Error('This PDF has no pages.')
    return {kind:'pdf',pages:pdf.getPageCount()}
  }
  if(!(head[0]===255&&head[1]===216||head[0]===137&&sig.slice(1,4)==='PNG'||sig.startsWith('RIFF')&&sig.slice(8,12)==='WEBP'))throw Error('Choose a PDF, JPG, PNG or WebP file.')
  const img=await openImage(file);try{if(img.width*img.height>48e6)throw Error('This image is over 48 megapixels. Resize it first.')}finally{img.release()}
  return {kind:'image',pages:1}
}
async function openImage(file){
  const url=URL.createObjectURL(file),img=new Image();img.src=url
  try{await img.decode();return {image:img,width:img.naturalWidth,height:img.naturalHeight,release:()=>URL.revokeObjectURL(url)}}catch{URL.revokeObjectURL(url);throw Error('This image could not be decoded.')}
}
async function add(files){
  if(busy||!files.length)return
  busy=true;render();$('error').textContent='';const errors=[]
  try{for(const file of files){try{
    if(entries.length>=40)throw Error('The limit is 40 files.')
    if(bytes()+file.size>100e6)throw Error('The combined limit is 100 MB.')
    $('status').textContent='Checking '+file.name+'…'
    const meta=await inspect(file);if(pages()+meta.pages>500)throw Error('The limit is 500 pages.')
    entries.push({file,...meta,id:++serial})
  }catch(err){const reason=/encrypt|password/i.test(err.message)?'This PDF is locked. Choose an unlocked copy.':err.message;errors.push(file.name+': '+reason)}}}
  finally{busy=false;render();$('error').textContent=errors.join('\n');$('status').textContent=entries.length?'Ready. Drag files or use the arrows to change their order.':'Choose files to begin.'}
}
async function addImage(doc,file){
  const img=await openImage(file);let canvas
  try{
    const scale=Math.min(1,3200/Math.max(img.width,img.height))
    canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale))
    const ctx=canvas.getContext('2d',{alpha:false});ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img.image,0,0,canvas.width,canvas.height)
    const blob=await new Promise(r=>canvas.toBlob(r,'image/jpeg',.94));if(!blob)throw Error('Could not prepare '+file.name)
    const photo=await doc.embedJpg(await blob.arrayBuffer());const [w,h]=img.width>img.height?[841.89,595.28]:[595.28,841.89];const p=doc.addPage([w,h]), fit=photo.scaleToFit(w,h)
    p.drawImage(photo,{...fit,x:(w-fit.width)/2,y:(h-fit.height)/2})
  }finally{img.release();if(canvas)canvas.width=canvas.height=1}
}
$('files').onchange=e=>{const files=Array.from(e.target.files);e.target.value='';add(files)}
const drop=$('drop')
drop.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();drop.classList.add('over')}}
drop.ondragleave=()=>drop.classList.remove('over');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');add([...e.dataTransfer.files])}
$('merge').onclick=async()=>{
  if(busy||!entries.length)return
  busy=true;render();$('error').textContent=''
  try{
    const out=await PDFDocument.create()
    for(const [i,x] of entries.entries()){
      $('status').textContent='Combining file '+(i+1)+' of '+entries.length+'…'
      if(x.kind==='pdf'){const src=await PDFDocument.load(await x.file.arrayBuffer());for(const p of await out.copyPages(src,src.getPageIndices()))out.addPage(p)}
      else await addImage(out,x.file)
    }
    const a=document.createElement('a'),url=URL.createObjectURL(new Blob([await out.save()],{type:'application/pdf'}));a.href=url
    const base=$('filename').value.trim().replace(/\.pdf$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').replace(/\.+$/,'').trim()
    a.download=(base||'merged')+'.pdf';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);$('status').textContent='Downloaded '+a.download+' · '+pages()+' pages.'
  }catch(e){$('error').textContent='Could not merge these files. '+e.message;$('status').textContent='Your originals are unchanged.'}
  finally{busy=false;render()}
}
render()
