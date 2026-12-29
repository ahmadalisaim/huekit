import {createWorker} from 'tesseract.js'
import workerUrl from 'tesseract.js/dist/worker.min.js?url'
import coreUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import {StandardFonts,pushGraphicsState,popGraphicsState,beginText,endText,setTextRenderingMode,TextRenderingMode,setFontAndSize,setTextMatrix,showText} from 'pdf-lib'

// The worker, portable WebAssembly engine, and English language model use the
// site's own origin. Nothing from the page image leaves this browser.
export async function createOcrSession({onProgress}={}) {
  let fail;const failure=new Promise((_,reject)=>{fail=reject}); const worker=await Promise.race([failure,createWorker('eng',1,{
    langPath:new URL('../../ocr-model/',document.baseURI).href,
    workerPath:new URL(workerUrl,location.href).href,workerBlobURL:false,
    corePath:new URL(coreUrl,location.href).href,cacheMethod:'write',
    errorHandler:e=>fail(new Error(String(e))),logger:m=>onProgress?.({status:m.status,progress:m.progress??0})
  })])
  const fonts=new WeakMap()
  return {
    close:()=>worker.terminate(),
    recognize:canvas=>worker.recognize(canvas,{}, {blocks:true,text:false}),
    async addOcrLayer({doc,page,canvas,placement:p}) {
      const result=await worker.recognize(canvas,{}, {blocks:true,text:false})
      let font=fonts.get(doc);if(!font){font=await doc.embedFont(StandardFonts.Helvetica);fonts.set(doc,font)}
      const key=page.node.newFontDictionary(font.name,font.ref)
      const sx=p.width/canvas.width,sy=p.height/canvas.height
      let words=0,skipped=0
      for(const block of result.data.blocks??[])for(const para of block.paragraphs??[])for(const line of para.lines??[])for(const word of line.words??[]){
        const t=word.text.normalize('NFKC').trim(),b=word.bbox
        if(!t||!b||b.x1<=b.x0||b.y1<=b.y0)continue
        let encoded;try{encoded=font.encodeText(t)}catch{skipped++;continue}
        const h=(b.y1-b.y0)*sy,fontSize=h/.82,width=font.widthOfTextAtSize(t,fontSize)
        if(!(width>0))continue
        page.pushOperators(pushGraphicsState(),beginText(),setTextRenderingMode(TextRenderingMode.Invisible),setFontAndSize(key,fontSize),setTextMatrix((b.x1-b.x0)*sx/width,0,0,1,p.x+b.x0*sx,p.y+p.height-b.y1*sy+h*.08),showText(encoded),endText(),popGraphicsState())
        words++
      }
      return {words,skipped}
    }
  }
}


