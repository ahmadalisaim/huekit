import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib'

const key=PDFName.of
const get=(d,n)=>d.get(key(n))
const has=(d,n)=>d.has(key(n))
const named=(d,n,s)=>d.lookup(key(n))===key(s)
const err=s=>new Error(s)
const tooBig='This PDF is too complex for this browser tool. Your original is unchanged.'
const signed='Signed PDFs and signature forms are left untouched. Choose an unsigned copy.'
const levels={gentle:null,balanced:{edge:2100,quality:.82},small:{edge:1400,quality:.65}}
const allowKeys=new Set(['Type','Subtype','Width','Height','BitsPerComponent','ColorSpace','Filter','Length','Interpolate','Name'])
const asNumber=(d,n)=>get(d,n) instanceof PDFNumber?get(d,n).asNumber():0

// Refuse signature-bearing structures even inside a direct dictionary or array.
function inspect(objects){
  if(objects.length>120000)throw err(tooBig)
  const seen=new Set(),pending=objects.map(x=>x[1]);let visited=0
  while(pending.length){
    const o=pending.pop()
    if(!(o instanceof PDFDict||o instanceof PDFArray||o instanceof PDFRawStream)||seen.has(o))continue
    seen.add(o);if(++visited>250000)throw err(tooBig)
    if(o instanceof PDFRawStream){pending.push(o.dict);continue}
    const vals=o instanceof PDFDict?o.values():o.asArray()
    if(o instanceof PDFDict){
      if(has(o,'ByteRange')||has(o,'Perms')||named(o,'Type','Sig')||named(o,'Type','DocTimeStamp')||named(o,'FT','Sig'))throw err(signed)
      if(has(o,'XFA'))throw err('This interactive form format is not supported. Your original is unchanged.')
    }
    for(const v of vals)if(v instanceof PDFDict||v instanceof PDFArray||v instanceof PDFRawStream)pending.push(v)
  }
}

function colorProfile(b){
  let p=2,profile=null
  while(p<b.length-3&&b[p++]===255){while(b[p]===255)p++;const m=b[p++];if(m===218||m===217)break;const l=b[p]*256+b[p+1];if(l<2||p+l>b.length)break
    if(m===226){if(profile)return null;profile=b.subarray(p+2,p+l)}p+=l}
  return profile
}

let defaultProfile
function browserProfile(){return defaultProfile??=(async()=>{
  try{const c=new OffscreenCanvas(16,16),g=c.getContext('2d',{colorSpace:'srgb'})
    g.fillStyle='#ff3300';g.fillRect(0,0,8,16);g.fillStyle='#11bb22';g.fillRect(8,0,8,16)
    return colorProfile(new Uint8Array(await(await c.convertToBlob({type:'image/jpeg',quality:.96})).arrayBuffer()))
  }catch{return null}
})()}

function compatibleJPEG(b,w,h,components,profile){
  if(b[0]!==255||b[1]!==216)return false
  let p=2,found=false
  while(p<b.length-3){
    if(b[p++]!==255)return false
    while(b[p]===255)p++
    const m=b[p++];if(m===218)return found;if(m===217)return false
    const l=b[p]*256+b[p+1];if(l<2||p+l>b.length)return false
    if(m===225||m===238)return false
    if(m===226&&(!profile||profile.length!==l-2||!profile.every((v,i)=>v===b[p+2+i])))return false
    if([192,193,194].includes(m)){
      if(l<8||b[p+2]!==8||b[p+3]*256+b[p+4]!==h||b[p+5]*256+b[p+6]!==w||b[p+7]!==components)return false
      found=true
    }
    p+=l
  }
  return false
}

async function reduceJpegPhoto(stream,setting){
  const d=stream.dict,raw=stream.getContents()
  const colors=get(d,'ColorSpace'),components=colors===key('DeviceRGB')?3:colors===key('DeviceGray')?1:0
  const w=asNumber(d,'Width'),h=asNumber(d,'Height')
  if(!components||!Number.isInteger(w)||!Number.isInteger(h)||w<=0||h<=0||w*h>16000000||!compatibleJPEG(raw,w,h,components,await browserProfile()))return null
  let image,canvas
  try{
    image=await createImageBitmap(new Blob([raw],{type:'image/jpeg'}),{imageOrientation:'none',colorSpaceConversion:'none'})
    if(image.width!==w||image.height!==h)return null
    const scale=Math.min(1,setting.edge/Math.max(w,h)),nw=Math.max(1,Math.round(w*scale)),nh=Math.max(1,Math.round(h*scale))
    canvas=new OffscreenCanvas(nw,nh);const ctx=canvas.getContext('2d',{alpha:false})
    ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,nw,nh)
    const out=await canvas.convertToBlob({type:'image/jpeg',quality:setting.quality})
    if(out.type!=='image/jpeg'||out.size>=raw.length*.98)return null
    const bytes=new Uint8Array(await out.arrayBuffer())
    const dict=d.clone();dict.set(key('Width'),PDFNumber.of(nw));dict.set(key('Height'),PDFNumber.of(nh));dict.set(key('ColorSpace'),key('DeviceRGB'))
    return PDFRawStream.of(dict,bytes)
  }catch{return null}finally{image?.close();if(canvas){canvas.width=1;canvas.height=1}}
}

// Re-encode large opaque FlateDecode RGB/Grayscale bitmaps (e.g., embedded PNG screenshots/scans)
// as JPEG when strictly smaller. Skips images with transparency (SMask/Mask) or custom predictors.
// Stop decoding at the declared pixel length. Do not materialize an
// arbitrarily large inflated stream from a small malformed PDF image.
async function inflateExact(raw,expected){
  const reader=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  const bytes=new Uint8Array(expected)
  let offset=0
  try{
    while(true){
      const {value,done}=await reader.read()
      if(done)return offset===expected?bytes:null
      if(value.length>expected-offset){await reader.cancel();return null}
      bytes.set(value,offset);offset+=value.length
    }
  }finally{reader.releaseLock()}
}

async function reduceFlatePhoto(stream,setting){
  if(typeof DecompressionStream==='undefined')return null
  const d=stream.dict,raw=stream.getContents()
  const colors=get(d,'ColorSpace'),components=colors===key('DeviceRGB')?3:colors===key('DeviceGray')?1:0
  const w=asNumber(d,'Width'),h=asNumber(d,'Height')
  if(!components||!Number.isInteger(w)||!Number.isInteger(h)||w<=0||h<=0||w*h>12000000)return null
  let srcCanvas,outCanvas
  try{
    const inflated=await inflateExact(raw,w*h*components)
    if(!inflated)return null
    const rgba=new Uint8ClampedArray(w*h*4)
    if(components===3){
      for(let i=0,j=0;i<inflated.length;i+=3,j+=4){rgba[j]=inflated[i];rgba[j+1]=inflated[i+1];rgba[j+2]=inflated[i+2];rgba[j+3]=255}
    }else{
      for(let i=0,j=0;i<inflated.length;i++,j+=4){const v=inflated[i];rgba[j]=v;rgba[j+1]=v;rgba[j+2]=v;rgba[j+3]=255}
    }
    srcCanvas=new OffscreenCanvas(w,h)
    srcCanvas.getContext('2d',{alpha:false}).putImageData(new ImageData(rgba,w,h),0,0)
    const scale=Math.min(1,setting.edge/Math.max(w,h)),nw=Math.max(1,Math.round(w*scale)),nh=Math.max(1,Math.round(h*scale))
    outCanvas=new OffscreenCanvas(nw,nh)
    const ctx=outCanvas.getContext('2d',{alpha:false})
    ctx.imageSmoothingQuality='high';ctx.drawImage(srcCanvas,0,0,nw,nh)
    const out=await outCanvas.convertToBlob({type:'image/jpeg',quality:setting.quality})
    if(out.type!=='image/jpeg'||out.size>=raw.length*.92)return null
    const bytes=new Uint8Array(await out.arrayBuffer())
    const dict=d.clone()
    dict.set(key('Width'),PDFNumber.of(nw));dict.set(key('Height'),PDFNumber.of(nh))
    dict.set(key('ColorSpace'),key('DeviceRGB'));dict.set(key('Filter'),key('DCTDecode'))
    return PDFRawStream.of(dict,bytes)
  }catch{return null}finally{
    if(srcCanvas){srcCanvas.width=1;srcCanvas.height=1}
    if(outCanvas){outCanvas.width=1;outCanvas.height=1}
  }
}

async function reducePhoto(stream,setting){
  if(!setting||typeof OffscreenCanvas==='undefined'||typeof createImageBitmap==='undefined')return null
  const d=stream.dict,raw=stream.getContents()
  if(raw.length<16384||!named(d,'Subtype','Image')||asNumber(d,'BitsPerComponent')!==8)return null
  if(!d.keys().every(k=>allowKeys.has(k.decodeText())))return null
  const filter=get(d,'Filter')
  if(filter===key('DCTDecode'))return reduceJpegPhoto(stream,setting)
  if(filter===key('FlateDecode'))return reduceFlatePhoto(stream,setting)
  return null
}

async function repack(s){
  const d=s.dict,b=s.getContents()
  if(typeof CompressionStream==='undefined'||!b.length||b.length>8e6||has(d,'Filter')||has(d,'DecodeParms')||has(d,'F'))return null
  const bytes=new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
  if(bytes.length+32>=b.length)return null
  const dict=d.clone();dict.set(key('Filter'),key('FlateDecode'));return PDFRawStream.of(dict,bytes)
}

self.onmessage=async({data:{file,level,engine}})=>{
  try{
    if(!(level in levels)||file.size>60e6||file.size<5)throw err('Choose a non-empty PDF under 60 MB.')
    const bytes=new Uint8Array(await file.arrayBuffer());if(!new TextDecoder().decode(bytes.subarray(0,1024)).includes('%PDF-'))throw err('This does not look like a PDF. Choose a PDF document.')
    let doc
    try{doc=await PDFDocument.load(bytes,{updateMetadata:false,throwOnInvalidObject:true})}
    catch(e){throw err(e?.name==='EncryptedPDFError'||String(e).includes('encrypted')?'Locked PDFs are left untouched. Choose an unlocked original.':'This PDF could not be read. Your original is unchanged.')}
    const objects=doc.context.enumerateIndirectObjects();inspect(objects)
    if(doc.getPageCount()>1500)throw err(tooBig)
    const pageStreams=new Set()
    for(const page of doc.getPages()){
      const streams=page.node.Contents()
      if(streams instanceof PDFArray){for(const x of streams.asArray())pageStreams.add(doc.context.lookup(x))}
      else if(streams)pageStreams.add(streams)
    }
    const photoCandidates=[]
    for(const [ref,s] of objects){
      if(!(s instanceof PDFRawStream))continue
      if(pageStreams.has(s)){const packed=await repack(s);if(packed)doc.context.assign(ref,packed);continue}
      if(levels[level]&&named(s.dict,'Subtype','Image'))photoCandidates.push([ref,s])
    }
    // Small images can run concurrently; large images run alone to avoid
    // multiplying decoder/canvas memory usage in mobile and desktop WebViews.
    let photos=0
    for(let i=0;i<photoCandidates.length;){
      const batch=[]
      let pixels=0
      while(i<photoCandidates.length&&batch.length<4){
        const candidate=photoCandidates[i]
        const d=candidate[1].dict
        const n=Math.max(1,asNumber(d,'Width')*asNumber(d,'Height'))
        if(batch.length&&pixels+n>4000000)break
        pixels+=n;batch.push(candidate);i++
      }
      self.postMessage({progress:'Optimizing images ('+i+' of '+photoCandidates.length+')…'})
      const results=await Promise.all(batch.map(([ref,s])=>reducePhoto(s,levels[level]).then(img=>[ref,img])))
      for(const [ref,img] of results){if(img){doc.context.assign(ref,img);photos++}}
    }
    self.postMessage({progress:'Packing PDF structure…'})
    let result=await doc.save({useObjectStreams:true,addDefaultPage:false,updateFieldAppearances:false})

    // Optional lossless QPDF structural pass: repackages objects without forcibly inflating every existing Flate stream.
    if(engine&&new URL(engine).origin===self.location.origin){
      try{
        self.postMessage({progress:'Removing unused objects & optimizing streams…'})
        const {optimize}=await import(/* @vite-ignore */engine)
        const opt=await optimize(result,{objectStreams:'generate',recompressFlate:false,removeUnreferenced:true})
        if(!opt.warnings?.length&&opt.bytes?.length&&opt.bytes.length<result.length)result=opt.bytes
      }catch{
        // Keep the pdf-lib output if QPDF optimization isn't applicable
      }
    }

    if(result.length>=bytes.length){self.postMessage({size:bytes.length,photos:0});return}
    self.postMessage({bytes:result,size:result.length,photos},[result.buffer])
  }catch(e){const safe=[signed,tooBig,'This ','Choose ','Locked ','Signed '];const msg=e?.message||'';self.postMessage({error:safe.some(s=>msg.startsWith(s))?msg:'Could not reduce this PDF. Your original is unchanged.'})}
}