import * as pdf from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {zipSync} from 'fflate'
import {excel,lines} from './formats.js'
import {editablePage} from './word-layout.js'
import {packageWord} from './word-package.js'
import {recoverPictures} from './word-pictures.js'
pdf.GlobalWorkerOptions.workerSrc=worker
const mime={xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',txt:'text/plain;charset=utf-8',jpg:'image/jpeg',png:'image/png',zip:'application/zip'}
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
export async function convertFile(file,f,base,j,say){
  let ext=f,blob,blank=0,total=0,itemCount=0,textLen=0,picturesSkipped=false,pictureCount=0
  try{
    say('Opening PDF…')
    const resources=new URL(import.meta.env.DEV?'/node_modules/pdfjs-dist/':'../../converter-resources/',document.baseURI).href
    const data=new Uint8Array(await file.arrayBuffer());check(j)
    j.task=pdf.getDocument({data,fontExtraProperties:f==='docx'&&j.wordMode!=='appearance',isEvalSupported:false,cMapUrl:resources+'cmaps/',cMapPacked:true,standardFontDataUrl:resources+'standard_fonts/',wasmUrl:resources+'wasm/',iccUrl:resources+'iccs/'})
    const doc=await j.task.promise, count=doc.numPages
    if(count>100)throw Error('Choose a PDF with 100 pages or fewer.');if(j.pages+count>200)throw Error('Batch limit: 200 pages. Try this file in a new batch.');j.pages+=count
    if((await doc.getMetadata()).info.EncryptFilterName)throw Error('Protected PDFs are not supported. Use an unprotected original.')
    const appearance=f==='docx'&&j.wordMode==='appearance'
    const imgs={},pages=[],extract=!appearance&&['docx','xlsx','txt'].includes(f);let deck,slideW,slideH
    if(f==='pptx'){const {default:Pptx}=await import('pptxgenjs');deck=new Pptx();deck.title=base;deck.author='HueKit'}
    for(let i=1;i<=count;i++){check(j);say('Converting page '+i+' of '+count+'…');await tick()
      const page=await doc.getPage(i)
      try{if(extract){const content=await page.getTextContent(),{items}=content;itemCount+=items.length
        textLen+=items.reduce((sum,v)=>sum+(v.str?.length||0),0)
        if(itemCount>150000||textLen>2000000)throw Error('Too much text for a browser export. Try a shorter PDF.')
        if(f==='docx'){const model=await editablePage(page,content,pdf);if(model.blank)blank++;else{const found=await recoverPictures(page,content,pdf);picturesSkipped||=found.skipped;model.pictures=[];for(const p of found.pictures){if(pictureCount>=80||total+p.image.byteLength>48*1024*1024){picturesSkipped=true;continue}model.pictures.push(p);pictureCount++;total+=p.image.byteLength}}pages.push(model)}
        else{const row=lines(items,page.getViewport({scale:1}));if(!row.length)blank++;pages.push(row)}
      }else{const {image,w,h}=await raster(page,f==='png'?'png':'jpg');total+=image.size
        if(total>64*1024*1024)throw Error('The rendered pages exceed 64 MB. Try JPG or convert a shorter PDF.')
        if(appearance){const vp=page.getViewport({scale:1});pages.push({image:new Uint8Array(await image.arrayBuffer()),w:vp.width,h:vp.height})}
        else if(f==='pptx'){if(!slideW){slideW=10*w/Math.max(w,h);slideH=10*h/Math.max(w,h);if(Math.min(slideW,slideH)<1)throw Error('This page shape is too narrow for PowerPoint. Try JPG instead.');deck.defineLayout({name:'PAGE',width:slideW,height:slideH});deck.layout='PAGE'}
          const s=Math.min(slideW/w,slideH/h);deck.addSlide().addImage({data:await dataurl(image),x:(slideW-w*s)/2,y:(slideH-h*s)/2,w:w*s,h:h*s,altText:'PDF page '+i})
        }else if(count===1)blob=image
        else imgs['page-'+String(i).padStart(3,'0')+'.'+f]=new Uint8Array(await image.arrayBuffer())
      }}finally{page.cleanup()}
    }
    check(j);if(extract&&blank===count)throw Error('No selectable text found. For scanned pages, choose Word with Keep page appearance, use JPG, PNG or PowerPoint, or apply OCR first.')
    say('Preparing download…');await tick();check(j)
    if(f==='docx')blob=new Blob([packageWord(pages)],{type:mime.docx})
    else if(f==='xlsx')blob=new Blob([excel(pages)],{type:mime.xlsx})
    else if(f==='txt')blob=new Blob([pages.map(rows=>rows.map(r=>r.map(c=>c.s).join('\t')).join('\n')).join('\n\f\n')],{type:mime.txt})
    else if(f==='pptx')blob=await deck.write({outputType:'blob',compression:true})
    else if(count>1){ext='zip';blob=new Blob([zipSync(imgs,{level:0})],{type:mime.zip})}
    check(j);return {blob,ext,base,warning:[blank?blank+' page(s) had no selectable text and are blank in the export.':'',picturesSkipped?'Some graphics could not be separated from their page. Choose Keep page appearance for full visual fidelity.':''].filter(Boolean).join(' ')}
  }finally{try{await j.task?.destroy()}catch{}j.task=null}
}
