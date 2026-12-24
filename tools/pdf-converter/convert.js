import * as pdf from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {zipSync} from 'fflate'
import {excel,lines,sheetCells} from './formats.js'
import {editablePage} from './word-layout.js'
import {packageWord} from './word-package.js'
import {recoverPictures} from './word-pictures.js'
import {analyzeWordGraphics} from './word-graphics.js'
import {unsafeProseColumns} from './word-confidence.js'
pdf.GlobalWorkerOptions.workerSrc=worker
const mime={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',txt:'text/plain;charset=utf-8',jpg:'image/jpeg',png:'image/png',zip:'application/zip'}
function check(j){if(j.cancelled)throw Error('Cancelled.')}
const tick=()=>new Promise(r=>setTimeout(r,0))
function dataurl(blob){return new Promise((ok,no)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=()=>no(Error('Could not encode the slide.'));reader.readAsDataURL(blob)})}
export function openPdf(data,fontExtraProperties=false){
 const resources=new URL(import.meta.env.DEV?'/node_modules/pdfjs-dist/':'../../converter-resources/',document.baseURI).href
 return pdf.getDocument({data,fontExtraProperties,isEvalSupported:false,cMapUrl:resources+'cmaps/',cMapPacked:true,standardFontDataUrl:resources+'standard_fonts/',wasmUrl:resources+'wasm/',iccUrl:resources+'iccs/'})
}
export function pageRange(value,count){
 if(!value?.trim())return Array.from({length:count},(_,i)=>i+1)
 const selected=new Set()
 for(const chunk of value.split(',')){
  const m=chunk.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/)
  if(!m)throw Error('Use page numbers or ranges, e.g. 1, 3-5.')
  const a=Number(m[1]),b=Number(m[2]||a)
  if(a<1||b<a||b>count)throw Error('Page range must be within 1-'+count+'.')
  for(let n=a;n<=b;n++)selected.add(n)
 }
 return [...selected].sort((a,b)=>a-b)
}
async function recognizePage(page,j,say){
 let canvas
 try{
  if(!j.ocrSession){const {createOcrSession}=await import('../document-scanner/ocr.js');j.ocrSession=await createOcrSession({onProgress:m=>say('English OCR: '+m.status+' '+Math.round(m.progress*100)+'%')})}
  check(j)
  const vp=page.getViewport({scale:1}),v2=page.getViewport({scale:Math.min(3,2400/Math.max(vp.width,vp.height))})
  canvas=document.createElement('canvas');canvas.width=Math.ceil(v2.width);canvas.height=Math.ceil(v2.height)
  await page.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport:v2,background:'#fff'}).promise
  const result=await Promise.race([j.ocrSession.recognize(canvas),j.stopped]);check(j)
  const items=[],sx=vp.width/canvas.width,sy=vp.height/canvas.height
  for(const block of result.data.blocks??[])for(const para of block.paragraphs??[])for(const line of para.lines??[])for(const word of line.words??[]){
   const b=word.bbox,s=word.text?.trim();if(!b||!s||word.confidence<30||b.x1<=b.x0||b.y1<=b.y0)continue
   const x=b.x0*sx,y=b.y1*sy,h=(b.y1-b.y0)*sy,[px,py]=vp.convertToPdfPoint(x,y)
   const [px1,py1]=vp.convertToPdfPoint(x+1,y),[px2,py2]=vp.convertToPdfPoint(x,y-h)
   items.push({str:s,width:(b.x1-b.x0)*sx,height:h,transform:[(px1-px)*h,(py1-py)*h,px2-px,py2-py,px,py],fontName:'OCR'})
  }
  return {items,styles:{OCR:{fontFamily:'Arial'}}}
 }finally{if(canvas)canvas.width=canvas.height=1}
}
async function raster(page,ext){
  const orig=page.getViewport({scale:1}), scale=Math.min(2,2400/Math.max(orig.width,orig.height))
  if(!Number.isFinite(scale)||orig.width<=0||orig.height<=0)throw Error('This page has invalid dimensions.')
  const vp=page.getViewport({scale}),c=document.createElement('canvas');c.width=Math.max(1,Math.ceil(vp.width));c.height=Math.max(1,Math.ceil(vp.height))
  try{await page.render({canvasContext:c.getContext('2d',{alpha:false}),viewport:vp,background:'#fff'}).promise
    return {image:await new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('Could not render a page image.')),mime[ext],.9)),w:c.width,h:c.height}
  }finally{c.width=c.height=1}
}
export async function convertFile(file,f,base,j,say){
  let ext=f,blob,blank=0,total=0,itemCount=0,textLen=0,pictureCount=0,scanFallback=0,ocrPages=0,ocrErrors=0;const previews=[],complexPages=[]
  try{
    say('Opening PDF.')
    const data=new Uint8Array(await file.arrayBuffer());check(j)
    j.task=openPdf(data,f==='docx'&&j.wordMode!=='appearance')
    const doc=await j.task.promise, count=doc.numPages
    if(count>100)throw Error('Choose a PDF with 100 pages or fewer.')
    const chosen=pageRange(j.range,count);if(j.pages+chosen.length>200)throw Error('Batch limit: 200 selected pages. Try this file in a new batch.');j.pages+=chosen.length
    if((await doc.getMetadata()).info.EncryptFilterName)throw Error('Protected PDFs are not supported. Use an unprotected original.')
    const appearance=f==='docx'&&j.wordMode==='appearance'
    const imgs={},pages=[],extract=!appearance&&['docx','xlsx','txt'].includes(f);let deck,slideW,slideH
    if(f==='pptx'){const {default:Pptx}=await import('pptxgenjs');deck=new Pptx();deck.title=base;deck.author='HueKit'}
    for(const i of chosen){check(j);say('Converting source page '+i+' of '+count+'.');await tick()
      const page=await doc.getPage(i)
      try{if(extract){
        let content=await page.getTextContent(),scanned=!content.items.some(it=>it.str?.trim()),ocr=false
        if(scanned&&j.ocr){try{content=await recognizePage(page,j,say);ocr=content.items.length>0;if(ocr)ocrPages++}catch(e){check(j);ocrErrors++}}
        const {items}=content;itemCount+=items.length
        textLen+=items.reduce((sum,v)=>sum+(v.str?.length||0),0)
        if(itemCount>150000||textLen>2000000)throw Error('Too much text for a browser export. Try a shorter PDF.')
        if(f==='docx'){
         let model,reason='',found=null
         if(!scanned&&!ocr){
          const graphics=await analyzeWordGraphics(page,content,pdf)
          if(graphics.complex)reason='complex graphics'
          const captured=new Set(graphics.regions.flatMap(r=>r.textIndices||[]))
          const editable={...content,items:content.items.filter((_,idx)=>!captured.has(idx))}
          if(!reason){
           found=await recoverPictures(page,editable,pdf,graphics.regions);model=await editablePage(page,editable,pdf,{preservePositions:found.pictures.length>0,originalItems:content.items})
           const diagnostics=model.diagnostics||{},ruled=diagnostics.ruledRegions||[]
           if(diagnostics.unmatchedRuledRegions?.length||graphics.ruleRegions?.some(g=>!ruled.some(r=>Math.max(0,Math.min(g.r,r.r)-Math.max(g.x,r.x))*Math.max(0,Math.min(g.b,r.b)-Math.max(g.y,r.y))>=.5*(g.r-g.x)*(g.b-g.y))))reason='uncertain table layout'
           else if(unsafeProseColumns(page,editable,pdf,ruled))reason='independent prose columns'
           else if(Number.isFinite(diagnostics.estimatedBodyHeight)&&diagnostics.estimatedBodyHeight>model.h*1.12)reason='layout overflow'
           if(!reason){
            if(found.skipped)reason='overlapping or unsupported graphics'
            else if(pictureCount+found.pictures.length>80||total+found.pictures.reduce((n,p)=>n+p.image.byteLength,0)>48*1024*1024)reason='too many separate graphics'
            else if(model.blank&&found.pictures.length)model.blank=false
           }
          }
         }else model=await editablePage(page,content,pdf)
         if(reason||model.blank){
          if(reason)complexPages.push(i);else{blank++;scanFallback++}
          const {image}=await raster(page,'jpg'),vp=page.getViewport({scale:1});total+=image.size
          if(total>64*1024*1024)throw Error('The rendered pages exceed 64 MB. Try a shorter PDF.')
          model={image:new Uint8Array(await image.arrayBuffer()),w:vp.width,h:vp.height}
         }else if(found){model.pictures=found.pictures;pictureCount+=found.pictures.length;total+=found.pictures.reduce((n,p)=>n+p.image.byteLength,0)}

         pages.push(model);previews.push({source:i,kind:model.image?'image':'word',model})
        }else{const row=lines(items,page.getViewport({scale:1}));if(!row.length)blank++;pages.push(row);previews.push({source:i,kind:f==='xlsx'?'sheet':'text',rows:f==='xlsx'?sheetCells(row):row})}
      }else{const {image,w,h}=await raster(page,f==='png'?'png':'jpg');total+=image.size
        if(total>64*1024*1024)throw Error('The rendered pages exceed 64 MB. Try JPG or convert a shorter PDF.')
        previews.push({source:i,kind:'image',blob:image})
        if(appearance){const vp=page.getViewport({scale:1});pages.push({image:new Uint8Array(await image.arrayBuffer()),w:vp.width,h:vp.height})}
        else if(f==='pptx'){if(!slideW){slideW=10*w/Math.max(w,h);slideH=10*h/Math.max(w,h);if(Math.min(slideW,slideH)<1)throw Error('This page shape is too narrow for PowerPoint. Try JPG instead.');deck.defineLayout({name:'PAGE',width:slideW,height:slideH});deck.layout='PAGE'}
          const s=Math.min(slideW/w,slideH/h);deck.addSlide().addImage({data:await dataurl(image),x:(slideW-w*s)/2,y:(slideH-h*s)/2,w:w*s,h:h*s,altText:'PDF page '+i})}
        else if(chosen.length===1)blob=image
        else imgs['page-'+String(i).padStart(3,'0')+'.'+f]=new Uint8Array(await image.arrayBuffer())
      }}finally{page.cleanup()}
    }
    check(j);if(extract&&blank===chosen.length&&!(f==='docx'&&j.ocr))throw Error('No selectable text found. For scanned pages, choose Word with Keep page appearance, use JPG, PNG or PowerPoint, or apply OCR first.')
    say('Preparing download.');await tick();check(j)
    if(f==='docx')blob=new Blob([packageWord(pages)],{type:mime.docx})
    else if(f==='xlsx')blob=new Blob([excel(pages)],{type:mime.xlsx})
    else if(f==='txt')blob=new Blob([pages.map(rows=>rows.map(r=>r.map(c=>c.s).join('\t')).join('\n')).join('\n\f\n')],{type:mime.txt})
    else if(f==='pptx')blob=await deck.write({outputType:'blob',compression:true})
    else if(chosen.length>1){ext='zip';blob=new Blob([zipSync(imgs,{level:0})],{type:mime.zip})}
    check(j);return {blob,ext,base,previews,warning:[complexPages.length?'Complex layout: source page(s) '+complexPages.join(', ')+' preserved as full-page pictures (not editable).':'',scanFallback?scanFallback+' scan page(s) kept as pictures (not editable).':blank?blank+' page(s) had no recognized text; those pages have no text in this export.':'',ocrPages?ocrPages+' scan page(s) recognized using English OCR. Review the text and layout; scan graphics may not be retained.':'',ocrErrors?'OCR could not read '+ocrErrors+' page(s).':''].filter(Boolean).join(' ')}
  }finally{try{await j.task?.destroy()}catch{}j.task=null}
}
