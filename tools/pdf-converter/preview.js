import {openPdf} from './convert.js'
import { mountResultActions } from '../../shared/workflow-results.js'
const $=id=>document.getElementById(id)
const node=(tag,cls)=>Object.assign(document.createElement(tag),cls?{className:cls}:{})
export function converterPreview(){
 let selected,task,doc,page=1,count=0,zoom=100,result,token=0,renderToken=0,urls=[],loading=false,mode='original'
 const resultHost=node('span','converter-open-with');$('preview-download').after(resultHost)
 const currentImage=()=>{if(!result)return null;if(['jpg','png'].includes(result.ext))return new File([result.blob],result.name,{type:result.blob.type});if(result.ext!=='zip'||mode==='original')return null;const p=result.previews.find(x=>x.source===page),blob=p?.blob;if(!blob||!['image/jpeg','image/png'].includes(blob.type))return null;return new File([blob],result.base+'-page-'+String(page).padStart(3,'0')+'.'+(blob.type==='image/jpeg'?'jpg':'png'),{type:blob.type})}
 const resultActions=mountResultActions(resultHost,{source:'pdf-converter',file:currentImage,status:msg=>{$('status').classList.remove('sr-only');$('status').textContent=msg}})
 const releaseUrls=()=>{urls.forEach(u=>URL.revokeObjectURL(u));urls=[]}
 const imgFrom=(blob)=>{const im=node('img','preview-image');const u=URL.createObjectURL(blob);urls.push(u);im.src=u;im.alt='Converted page';return im}
 function blank(target,message){target.replaceChildren(node('p','preview-empty'));target.firstChild.textContent=message}
 const narrow=()=>matchMedia('(max-width:820px)').matches
 function setMode(next){
  mode=result?((next==='compare'&&narrow())?'converted':next):'original'
  const comparison=$('comparison');comparison.dataset.mode=mode;comparison.dataset.mobile=mode
  const tabs=document.querySelector('.preview-tabs')||$('preview-tabs');if(tabs)tabs.hidden=!result
  for(const tab of document.querySelectorAll('[data-preview]')){
   tab.hidden=tab.dataset.preview==='compare'&&narrow()
   tab.disabled=!result
   tab.setAttribute('aria-pressed',String(tab.dataset.preview===mode))
  }
 }
 function fit(target,w,h){
  const stage=target.parentElement,css=getComputedStyle(stage)
  const width=Math.min(760,stage.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight))
  const height=stage.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom)
  return Math.max(.05,Math.min(2.5,(width>0?width:320)/w,height>0?height/h:1))*zoom/100
 }
 function buttons(){
  setMode(mode)
  $('source-page').textContent=count?'Source page '+page+' / '+count:'No PDF selected'
  $('prev-page').disabled=!doc||page<=1;$('next-page').disabled=!doc||page>=count
  $('zoom-label').textContent=zoom+'%';$('zoom-in').disabled=zoom>=200;$('zoom-out').disabled=zoom<=75
  $('preview-name').textContent=selected?.file.name||'Choose a PDF'
  const download=$('preview-download');download.hidden=!result;if(result){download.href=result.url;download.download=result.name;download.textContent='Download '+({docx:'Word',xlsx:'Excel',pptx:'PowerPoint',txt:'text',jpg:'JPG',png:'PNG',zip:'ZIP'}[result.ext||result.name.split('.').at(-1)]||'file')}else download.removeAttribute('href')
  resultActions.refresh()
  const note=$('preview-note')||document.querySelector('.preview-note')
  if(note){
   note.hidden=!result||mode==='original'
   note.textContent=result?.ext==='docx'?'Editable Word preview is approximate; page-image sections cannot be edited as text.':result?.ext==='xlsx'?'Spreadsheet preview is approximate. Layout in Excel may differ.':result?.ext==='pptx'?'Slides preserve page appearance as images; text is not editable.':'Preview follows source pages.'
  }
 }
 function drawResult(){
  releaseUrls();const target=$('converted-paper'),p=result?.previews?.find(x=>x.source===page);if(mode==='original'){target.replaceChildren();return}
  if(!result){blank(target,'Convert the PDF to see the result here.');return}
  if(!p){blank(target,'This source page was not included in the conversion.');return}
  if(p.kind==='image'){
   const im=imgFrom(p.blob||new Blob([p.model.image],{type:'image/jpeg'}))
   const size=()=>{if(!im.naturalWidth)return;im.style.width=im.naturalWidth*fit(target,im.naturalWidth,im.naturalHeight)+'px';im.style.maxWidth='none'}
   im.addEventListener('load',size,{once:true});target.replaceChildren(im);size();return
  }
  if(p.kind==='text'||p.kind==='sheet'){
   const content=node(p.kind==='text'?'pre':'table',p.kind==='text'?'preview-text':'preview-sheet');content.style.fontSize=12*zoom/100+'px'
   if(p.kind==='text')content.textContent=p.rows.map(r=>r.map(c=>c.s).join('\t')).join('\n')||'No recognized text'
   else for(const row of p.rows){const tr=content.insertRow();let col=0;for(const c of row){if(c.col>col){const empty=tr.insertCell();empty.colSpan=c.col-col}tr.insertCell().textContent=c.s;col=c.col+1}}
   target.replaceChildren(content);return
  }
  const m=p.model,scale=fit(target,m.w,m.h)
  const wrapper=node('div','word-scale'),paper=node('div','word-paper')
  wrapper.style.width=m.w*scale+'px';wrapper.style.height=m.h*scale+'px'
  paper.style.width=m.w+'px';paper.style.minHeight=m.h+'px';paper.style.padding=[m.margin.top,m.margin.right,m.margin.bottom,m.margin.left].map(x=>x+'px').join(' ');paper.style.transform='scale('+scale+')'
  const xml=new DOMParser().parseFromString('<root xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'+m.body+'</root>','application/xml')
  const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main',attr=(e,k)=>e?.getAttributeNS(W,k),kids=(e,k)=>Array.from(e?.children||[]).filter(n=>n.localName===k),prop=(e,k)=>kids(e,k)[0]
  function paragraph(e){
   const el=node('div','word-paragraph'),pr=prop(e,'pPr'),sp=prop(pr,'spacing'),ind=prop(pr,'ind'),align=attr(prop(pr,'jc'),'val')
   el.style.marginTop=(Number(attr(sp,'before'))||0)/20+'px';el.style.marginBottom=(Number(attr(sp,'after'))||0)/20+'px';el.style.marginLeft=(Number(attr(ind,'left'))||0)/20+'px'
   if(align)el.style.textAlign=align
   if(attr(sp,'lineRule')==='exact')el.style.lineHeight=Number(attr(sp,'line'))/20+'px'
   for(const r of kids(e,'r')){const rp=prop(r,'rPr'),f=prop(rp,'rFonts'),span=node('span')
    const sz=Number(attr(prop(rp,'sz'),'val'))/2;if(sz)span.style.fontSize=sz+'px'
    const family=attr(f,'ascii');if(family)span.style.fontFamily=family
    if(prop(rp,'b'))span.style.fontWeight='bold';if(prop(rp,'i'))span.style.fontStyle='italic'
    const color=attr(prop(rp,'color'),'val');if(/^[a-f0-9]{6}$/i.test(color||''))span.style.color='#'+color
    for(const c of r.children)if(c.localName==='t')span.append(document.createTextNode(c.textContent));else if(c.localName==='br')span.append(node('br'))
    el.append(span)
   }
   if(!el.textContent&&!el.children.length)el.append(node('br'))
   return el
  }
  function table(e){
   const t=node('table','word-grid'),pr=prop(e,'tblPr'),grid=prop(e,'tblGrid'),cols=kids(grid,'gridCol'),cg=node('colgroup')
   for(const col of cols){const c=node('col');c.style.width=(Number(attr(col,'w'))/20)+'px';cg.append(c)}
   t.style.width=cols.reduce((a,c)=>a+Number(attr(c,'w'))/20,0)+'px';t.style.marginLeft=Number(attr(prop(pr,'tblInd'),'w'))/20+'px';t.append(cg)
   for(const row of kids(e,'tr')){const tr=t.insertRow();const h=attr(prop(prop(row,'trPr'),'trHeight'),'val');if(h)tr.style.height=Number(h)/20+'px'
    for(const cell of kids(row,'tc')){const td=tr.insertCell(),pr=prop(cell,'tcPr'),span=Number(attr(prop(pr,'gridSpan'),'val'));if(Number.isInteger(span)&&span>1&&span<=64)td.colSpan=span;const v=attr(prop(pr,'vAlign'),'val'),fill=attr(prop(pr,'shd'),'fill');if(v==='center')td.style.verticalAlign='middle';if(/^[a-f0-9]{6}$/i.test(fill||''))td.style.backgroundColor='#'+fill;for(const p of kids(cell,'p'))td.append(paragraph(p))}}
   return t
  }
  for(const e of xml.documentElement.children){if(e.localName==='p')paper.append(paragraph(e));if(e.localName==='tbl')paper.append(table(e))}
  for(const p of m.pictures||[]){const im=imgFrom(new Blob([p.image],{type:'image/jpeg'}));Object.assign(im.style,{position:'absolute',left:p.x+'px',top:p.y+'px',width:p.w+'px',height:p.h+'px'});paper.append(im)}
  wrapper.append(paper);target.replaceChildren(wrapper)
 }
 async function redraw(){
  buttons();drawResult()
  if(mode==='converted'){renderToken++;return}
  if(!doc){if(!loading)blank($('original-paper'),selected?'Preview unavailable for this PDF.':'Your original PDF will appear here.');return}
  const my=++renderToken,active=doc,idx=page,target=$('original-paper');blank(target,'Rendering source page '+idx+'…')
  try{const p=await active.getPage(idx);if(my!==renderToken)return;const v=p.getViewport({scale:1})
   const scale=fit(target,v.width,v.height),vp=p.getViewport({scale})
   const c=node('canvas','original-canvas'),dpr=Math.min(devicePixelRatio,2,2400/Math.max(vp.width,vp.height));c.width=Math.ceil(vp.width*dpr);c.height=Math.ceil(vp.height*dpr);c.style.width=vp.width+'px';c.style.height=vp.height+'px'
   await p.render({canvasContext:c.getContext('2d',{alpha:false}),viewport:vp,transform:[dpr,0,0,dpr,0,0],background:'#fff'}).promise
   if(my===renderToken)target.replaceChildren(c)
  }catch{if(my===renderToken)blank(target,'Preview unavailable for this page.')}
 }
 async function select(q,o,viewReady=false){
  const changed=q!==selected,previous=result,newResult=!!o&&o!==result;result=o
  if(!changed){
   if(viewReady===true&&o){page=o.previews[0]?.source||page;setMode('converted');await redraw();return}
   if(viewReady==='file'){page=1;setMode('original');await redraw();return}
   if(previous&&!o){setMode('original');await redraw();return}
   if(newResult){setMode('original');buttons();return}
   buttons();return
  }
  selected=q;page=viewReady===true&&o?o.previews[0]?.source||1:1;count=0;doc=null;loading=!!q;setMode(viewReady===true&&o?'converted':'original');drawResult();renderToken++;const my=++token
  $('recommendation').textContent=q?'Inspecting the first few pages locally…':'Load a PDF for a layout recommendation.'
  blank($('original-paper'),q?'Opening local preview…':'Your original PDF will appear here.');buttons()
  const old=task;task=null;try{await old?.destroy()}catch{}
  if(!q||my!==token)return
  try{
   const data=new Uint8Array(await q.file.arrayBuffer());if(my!==token)return
   const current=task=openPdf(data);const d=await current.promise
   if(my!==token)return
   doc=d;count=d.numPages;loading=false;await redraw()
   let text=0,pages=0
   for(let i=1;i<=Math.min(count,3);i++){if(my!==token)return;const p=await d.getPage(i),c=await p.getTextContent();pages++;if(c.items.some(x=>x.str?.trim()))text++}
   if(my===token)$('recommendation').textContent=text===pages?'Selectable text in '+pages+' sampled page(s). Editable layout is a good starting point.':text===0?'No selectable text in '+pages+' sampled page(s). Keep page appearance, or enable English OCR.':'Mixed text and scanned pages in this sample. Editable + OCR or Keep page appearance may help.'
  }catch{if(my===token){loading=false;blank($('original-paper'),'Preview unavailable for this PDF.');$('recommendation').textContent='Could not inspect layout.'}}
 }
 $('prev-page').onclick=()=>{if(page>1){page--;redraw()}};$('next-page').onclick=()=>{if(page<count){page++;redraw()}}
 $('zoom-in').onclick=()=>{zoom=Math.min(200,zoom+25);redraw()};$('zoom-out').onclick=()=>{zoom=Math.max(75,zoom-25);redraw()}
 if($('fit-page'))$('fit-page').onclick=()=>{zoom=100;redraw()}
 for(const tab of document.querySelectorAll('[data-preview]'))tab.onclick=()=>{if(tab.dataset.preview!=='original'&&result&&!result.previews.some(p=>p.source===page))page=result.previews[0]?.source||page;setMode(tab.dataset.preview);requestAnimationFrame(redraw)}
 let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(redraw,150)})
 setMode('original')
 return {select,clear:()=>{result=null;setMode('original');redraw()}}
}
