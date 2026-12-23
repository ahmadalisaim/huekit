import * as pdf from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {zipSync} from 'fflate'
import {excel,word,lines} from './formats.js'
pdf.GlobalWorkerOptions.workerSrc=worker
const $=id=>document.getElementById(id)
const say=s=>{$('status').textContent=s}
const formats={
  docx:['Word','Extracts selectable text as editable paragraphs. Complex columns and original styling may not carry over.'],
  xlsx:['Excel','Infers rows and columns from selectable text. One sheet per page; all values are text so IDs keep leading zeros. Review the result before calculating.'],
  pptx:['PowerPoint','Preserves the appearance as one page image per slide. Individual words and shapes are not editable.'],
  txt:['plain text','Extracts selectable text in approximate reading order. Columns and tables may need cleanup.'],
  jpg:['JPG','Saves one JPG per page, bundled into a ZIP for multiple pages. Up to 144 dpi, with a 2400-pixel long edge.'],
  png:['PNG','Saves one PNG per page, bundled into a ZIP for multiple pages. Up to 144 dpi, with a 2400-pixel long edge.']
}
const mime={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',txt:'text/plain;charset=utf-8',jpg:'image/jpeg',png:'image/png',zip:'application/zip'}
const fmt=()=>document.querySelector('[name="fmt"]:checked').value
let file,job,output,busy=false
function clear(){if(output)URL.revokeObjectURL(output.url);output=null;$('result').hidden=true;$('download').removeAttribute('href');$('download').removeAttribute('download');$('out-name').textContent='';$('out-size').textContent='';$('status').classList.remove('sr-only')}
function showResult(blob,name,warning){
  output={url:URL.createObjectURL(blob)};const link=$('download')
  link.href=output.url;link.download=name;$('out-name').textContent=name
  const exact=blob.size.toLocaleString()+' bytes'
  $('out-size').textContent=blob.size<1024?exact:blob.size<1048576?(blob.size/1024).toFixed(1)+' KB':(blob.size/1048576).toFixed(1)+' MB'
  $('out-size').title=exact;$('result').hidden=false
  $('status').classList.toggle('sr-only',!warning);say(warning||name+' is ready to download.')
}
function update(){const f=fmt();$('hint').textContent=formats[f][1];$('run').textContent=busy?'Converting\u2026':'Convert PDF';$('run').setAttribute('aria-busy',String(busy));$('run').disabled=!file||busy;$('file').disabled=busy;$('formats').disabled=busy;$('cancel').hidden=!busy}
$('file').onchange=()=>{clear();file=$('file').files[0];if(file&&(!file.size||file.size>50*1024*1024)){file=null;$('file').value='';say('Choose a nonempty PDF of 50 MB or less.')}else say(file?'Ready to convert.':'Choose a PDF to start.');$('file-info').textContent=file?file.name:'Up to 50 MB and 100 pages. The original stays unchanged.';update()}
$('formats').onchange=()=>{clear();update();say(file?'Ready to convert.':'Choose a PDF to start.')}
$('cancel').onclick=()=>{if(job){job.cancelled=true;job.task?.destroy().catch(()=>{});say('Cancelling…')}}
function check(j){if(j.cancelled)throw Error('Cancelled.')}
const tick=()=>new Promise(r=>setTimeout(r,0))
function dataurl(blob){return new Promise((ok,no)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=()=>no(Error('Could not encode the slide.'));reader.readAsDataURL(blob)})}
async function raster(page,ext){
  const orig=page.getViewport({scale:1}), scale=Math.min(2,2400/Math.max(orig.width,orig.height))
  if(!Number.isFinite(scale)||orig.width<=0||orig.height<=0)throw Error('This page has invalid dimensions.')
  const vp=page.getViewport({scale}),c=document.createElement('canvas');c.width=Math.max(1,Math.ceil(vp.width));c.height=Math.max(1,Math.ceil(vp.height))
  try{await page.render({canvasContext:c.getContext('2d',{alpha:false}),viewport:vp,background:'#fff'}).promise
    return {image:await new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('Could not render a page image.')),mime[ext],.9)),w:c.width,h:c.height}
  }finally{c.width=c.height=1}
}
$('run').onclick=async()=>{
  if(!file||busy)return
  clear();busy=true;update();const j=job={cancelled:false},f=fmt(),base=(file.name.replace(/\.pdf$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').trim()||'document').slice(0,100)
  let ext=f,blob,blank=0,total=0,itemCount=0,textLen=0
  try{
    say('Opening PDF…')
    const resources=new URL(import.meta.env.DEV?'/node_modules/pdfjs-dist/':'../../converter-resources/',document.baseURI).href
    const data=new Uint8Array(await file.arrayBuffer());check(j)
    j.task=pdf.getDocument({data,isEvalSupported:false,cMapUrl:resources+'cmaps/',cMapPacked:true,standardFontDataUrl:resources+'standard_fonts/',wasmUrl:resources+'wasm/',iccUrl:resources+'iccs/'})
    const doc=await j.task.promise, count=doc.numPages
    if(count>100)throw Error('Choose a PDF with 100 pages or fewer.')
    if((await doc.getMetadata()).info.EncryptFilterName)throw Error('Protected PDFs are not supported. Use an unprotected original.')
    const imgs={},pages=[],extract=['docx','xlsx','txt'].includes(f);let deck,slideW,slideH
    if(f==='pptx'){const {default:Pptx}=await import('pptxgenjs');deck=new Pptx();deck.title=base;deck.author='HueKit'}
    for(let i=1;i<=count;i++){check(j);say('Converting page '+i+' of '+count+'…');await tick()
      const page=await doc.getPage(i)
      try{if(extract){const {items}=await page.getTextContent();itemCount+=items.length
        textLen+=items.reduce((sum,v)=>sum+(v.str?.length||0),0)
        if(itemCount>150000||textLen>2000000)throw Error('Too much text for a browser export. Try a shorter PDF.')
        const row=lines(items,page.getViewport({scale:1}));if(!row.length)blank++;pages.push(row)
      }else{const {image,w,h}=await raster(page,f==='png'?'png':'jpg');total+=image.size
        if(total>64*1024*1024)throw Error('The rendered pages exceed 64 MB. Try JPG or convert a shorter PDF.')
        if(f==='pptx'){if(!slideW){slideW=10*w/Math.max(w,h);slideH=10*h/Math.max(w,h);if(Math.min(slideW,slideH)<1)throw Error('This page shape is too narrow for PowerPoint. Try JPG instead.');deck.defineLayout({name:'PAGE',width:slideW,height:slideH});deck.layout='PAGE'}
          const s=Math.min(slideW/w,slideH/h);deck.addSlide().addImage({data:await dataurl(image),x:(slideW-w*s)/2,y:(slideH-h*s)/2,w:w*s,h:h*s,altText:'PDF page '+i})
        }else if(count===1)blob=image
        else imgs['page-'+String(i).padStart(3,'0')+'.'+f]=new Uint8Array(await image.arrayBuffer())
      }}finally{page.cleanup()}
    }
    check(j);if(extract&&blank===count)throw Error('No selectable text found. For scanned pages, choose JPG, PNG or PowerPoint, or apply OCR first.')
    say('Preparing download…');await tick();check(j)
    if(f==='docx')blob=new Blob([word(pages)],{type:mime.docx})
    else if(f==='xlsx')blob=new Blob([excel(pages)],{type:mime.xlsx})
    else if(f==='txt')blob=new Blob([pages.map(rows=>rows.map(r=>r.map(c=>c.s).join('\t')).join('\n')).join('\n\f\n')],{type:mime.txt})
    else if(f==='pptx')blob=await deck.write({outputType:'blob',compression:true})
    else if(count>1){ext='zip';blob=new Blob([zipSync(imgs,{level:0})],{type:mime.zip})}
    check(j);showResult(blob,base+(ext==='zip'?'-'+f:'')+'.'+ext,blank?blank+' page(s) had no selectable text and are blank in the export.':'')
  }catch(e){say(j.cancelled?'Cancelled.':e.name==='PasswordException'?'This PDF is password-protected. Use an unprotected original.':'Could not convert: '+e.message)}
  finally{try{await j.task?.destroy()}catch{}job=null;busy=false;update()}
}
window.addEventListener('pagehide',e=>{if(!e.persisted)clear()});update();say('Choose a PDF to start.')