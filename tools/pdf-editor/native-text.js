// Edit supported native PDF text operators, never mask existing text.
// This intentionally supports a small, well-defined subset of PDF text semantics.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, StandardFontEmbedder, StandardFonts, decodePDFRawStream } from 'pdf-lib'

import { embeddedCodec } from './native-fonts.js'

const key = PDFName.of
const latin = new Set(Object.values(StandardFonts).filter(f => !['Symbol','ZapfDingbats'].includes(f)))
const white = /[\x00\t\n\f\r ]/
const delim = /[\x00\t\n\f\r ()<>[\]{}\/%]/
const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/
const identity = [1,0,0,1,0,0]
const mul = (a,b) => [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]]
const shift = (m,x,y) => m && mul(m,[1,0,0,1,x,y])
const near = (a,b) => Math.abs(a-b)<1e-7
const bytesToString = data => {let s='';for(let i=0;i<data.length;i+=16000)s+=String.fromCharCode(...data.subarray(i,i+16000));return s}
const stringToBytes = s => Uint8Array.from(s,c=>c.charCodeAt(0))
const hexBytes = bytes => '<'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')+'>'
const name = (dict,keyName) => {const v=dict?.lookup(key(keyName));return v instanceof PDFName?v.decodeText():null}

// Byte-preserving lexical scanner: token spans refer to the uncompressed page content.
function lex(src) {
 let i=0
 function skip(){while(i<src.length){if(white.test(src[i]))i++;else if(src[i]==='%'){while(i<src.length&&!/[\r\n]/.test(src[i]))i++}else break}}
 function token(depth=0){
  if(depth>32)throw Error('Nested content')
  skip();if(i>=src.length)return null
  const start=i,c=src[i++]
  if(c==='('){
   const b=[];let n=1
   while(i<src.length&&n){let c=src[i++];if(c==='\\'){
    if(i===src.length)throw Error('Incomplete string')
    c=src[i++]
    if(/[0-7]/.test(c)){let o=c;while(o.length<3&&/[0-7]/.test(src[i]||''))o+=src[i++];b.push(parseInt(o,8)&255)}
    else if(c==='\r'){if(src[i]==='\n')i++}
    else if(c!=='\n')b.push(({n:10,r:13,t:9,b:8,f:12})[c]??c.charCodeAt(0))
   }else if(c==='('){n++;b.push(40)}else if(c===')'){if(--n)b.push(41)}
   else if(c==='\r'){if(src[i]==='\n')i++;b.push(10)}else b.push(c.charCodeAt(0))}
   if(n)throw Error('Incomplete string')
   return {type:'string',value:Uint8Array.from(b),start,end:i}
  }
  if(c==='<'&&src[i]!=='<'){
   let h='';while(i<src.length&&src[i]!=='>'){if(!white.test(src[i]))h+=src[i];i++}
   if(src[i++]!=='>'||!/^[a-f\d]*$/i.test(h))throw Error('Invalid hex string')
   if(h.length%2)h+='0'
   return {type:'string',value:Uint8Array.from(h.match(/../g)||[],x=>parseInt(x,16)),start,end:i}
  }
  if(c==='['||c==='<'&&src[i]==='<'){
   const dict=c==='<';if(dict)i++
   const value=[]
   while(true){skip();if(dict?src.slice(i,i+2)==='>>':src[i]===']'){i+=dict?2:1;break}
    const part=token(depth+1);if(!part)throw Error('Incomplete composite');value.push(part)
   }
   return {type:dict?'dict':'array',value,start,end:i}
  }
  if(c==='/'){while(i<src.length&&!delim.test(src[i]))i++;return {type:'name',value:src.slice(start+1,i).replace(/#([\da-f]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16))),start,end:i}}
  if(delim.test(c))throw Error('Unexpected delimiter')
  while(i<src.length&&!delim.test(src[i]))i++
  const raw=src.slice(start,i)
  return {type:number.test(raw)?'number':/^(true|false|null)$/.test(raw)?'literal':'word',value:number.test(raw)?Number(raw):raw,start,end:i}
 }
 const result=[];let v
 while((v=token())){if(v.type==='word'&&v.value==='BI')throw Error('Inline image content');result.push(v)}
 return result
}
function getFont(fonts,resourceName){
 try {
  const d=fonts?.lookup(key(resourceName))
  if(!(d instanceof PDFDict))return null
  if(name(d,'Subtype')!=='Type1'||d.has(key('FontDescriptor'))||d.has(key('Widths'))||d.has(key('ToUnicode')))return embeddedCodec(d)
  const base=name(d,'BaseFont'),encoding=name(d,'Encoding')
  if(!latin.has(base)||(d.has(key('Encoding'))&&encoding!=='WinAnsiEncoding'&&encoding!=='StandardEncoding'))return null
  return {name:base,win:encoding==='WinAnsiEncoding',embed:StandardFontEmbedder.for(base)}
 }catch{return null}
}
function encoding(font, text){
 if(!text||/[\u0000-\u001f\u007f-\u009f\u00ad]/.test(text))throw Error('Use printable text in the original font.')
 if(font.encode)return font.encode(text)
 if(!font.win&&/[^\x20-\x7e]|['`]/.test(text))throw Error('This PDF font supports only basic Latin text.')
 try{
  const hex=font.embed.encodeText(text).asBytes()
  // Standard font metric advances without discretionary kerning (TJ handles those explicitly).
  const units=font.embed.encodeTextAsGlyphs(text).reduce((a,g)=>a+font.embed.widthOfGlyph(g.name),0)
  return {bytes:hex,units}
 }catch{throw Error('Some replacement characters are unavailable in the original PDF font.')}
}
function decodeString(font,value){
 if(font.decode)return font.decode(value)
 const text=font.win?new TextDecoder('windows-1252').decode(value):bytesToString(value)
 const enc=encoding(font,text)
 if(enc.bytes.length!==value.length||enc.bytes.some((b,i)=>b!==value[i]))throw Error('Unsupported glyph mapping')
 return {text,units:enc.units}
}
const initial=()=>({ctm:identity,font:null,size:0,tc:0,tw:0,tz:100,tr:0,ts:0,leading:0,unsafe:false})
const num=(v,n)=>v.length===n&&v.every(t=>t.type==='number'&&Number.isFinite(t.value))?v.map(t=>t.value):null
function hasSignature(context){
 const visited=new Set()
 function scan(v){
  if(!v||visited.has(v)||v instanceof PDFRef)return false // all indirect objects are visited separately
  visited.add(v)
  if(v instanceof PDFRawStream)return scan(v.dict)
  if(v instanceof PDFDict){if(name(v,'FT')==='Sig'||name(v,'Type')==='Sig'||v.has(key('ByteRange')))return true;return v.entries().some(([,child])=>scan(child))}
  if(v instanceof PDFArray){for(let i=0;i<v.size();i++)if(scan(v.get(i)))return true}
  return false
 }
 return context.enumerateIndirectObjects().some(([,v])=>scan(v))
}
function safeGS(ext,p){
 try {
  if(p.length!==1||p[0].type!=='name'||!(ext instanceof PDFDict))return false
  const d=ext.lookup(key(p[0].value))
  if(!(d instanceof PDFDict))return false
  return d.entries().every(([k])=>{
   const n=k.decodeText(),v=d.lookup(k)
   if(n==='Type')return name(d,n)==='ExtGState'
   if(n==='BM')return name(d,n)==='Normal'
   if(n==='SMask')return name(d,n)==='None'
   if(['CA','ca'].includes(n))return v?.asNumber?.()===1
   // These parameters affect strokes or rendering hints only, not text advances.
   if(['LW','LC','LJ','ML','FL','SM'].includes(n))return Number.isFinite(v?.asNumber?.())
   if(n==='AIS'||n==='TK'||n==='OP'||n==='op'||n==='SA')return String(v)==='false'||String(v)==='true'
   return false
  })
 }catch{return false}
}
function inspectPage(target,pageIndex){
 const page=target.getPage(pageIndex-1),context=target.context
 if(page.getRotation().angle%360!==0)return null
 if(target.catalog.has(key('Perms')))return null
 if(hasSignature(context))return null
 const contents=page.node.Contents()
 const streams=contents instanceof PDFArray?Array.from({length:contents.size()},(_,i)=>contents.lookup(i)):contents?[contents]:[]
 if(!streams.length||streams.length>256||streams.some(s=>!(s instanceof PDFRawStream)||s.dict.keys().some(k=>!['Length','Filter','DecodeParms'].includes(k.decodeText()))))return null
 const src=streams.map(s=>bytesToString(decodePDFRawStream(s).decode())).join('\n')
 if(src.length>20*1024*1024)return null
 const tokens=lex(src),resources=page.node.Resources(),fonts=resources?.lookup(key('Font')),ext=resources?.lookup(key('ExtGState')),candidates=[]
 const fontCache=new Map()
 let g=initial(),stack=[],operands=[],tm=null,line=null,inText=false,marked=[],show=0
 for(const t of tokens){
  if(t.type!=='word'){operands.push(t);continue}
  const a=operands;operands=[];const op=t.value
  if(op==='q'){if(a.length)return null;stack.push({...g})}
  else if(op==='Q'){if(a.length||!stack.length)return null;g=stack.pop()}
  else if(op==='cm'){const n=num(a,6);if(!n)return null;g.ctm=mul(g.ctm,n)}
  else if(op==='BT'){if(inText||a.length)return null;inText=true;tm=line=identity}
  else if(op==='ET'){if(!inText||a.length)return null;inText=false;tm=line=null}
  else if(op==='BMC'||op==='BDC'){
   const property=a[1];const safe=op==='BDC'&&a.length===2&&a[0].type==='name'&&!['OC','Artifact'].includes(a[0].value)&&property?.type==='dict'&&property.value.length===2&&property.value[0].type==='name'&&property.value[0].value==='MCID'&&property.value[1].type==='number'&&Number.isInteger(property.value[1].value)&&property.value[1].value>=0
   marked.push(!safe)
  }
  else if(op==='EMC'){if(!marked.length||a.length)return null;marked.pop()}
  else if(op==='gs'){if(!safeGS(ext,a))g.unsafe=true}
  else if(op==='Tf'){if(a.length!==2||a[0].type!=='name'||a[1].type!=='number')return null;if(!fontCache.has(a[0].value))fontCache.set(a[0].value,getFont(fonts,a[0].value));g.font=fontCache.get(a[0].value);g.size=a[1].value}
  else if(['Tc','Tw','Tz','Tr','Ts','TL'].includes(op)){const n=num(a,1);if(!n)return null;g[{Tc:'tc',Tw:'tw',Tz:'tz',Tr:'tr',Ts:'ts',TL:'leading'}[op]]=n[0]}
  else if(op==='Tm'){const n=num(a,6);if(!inText||!n)return null;tm=line=n}
  else if(op==='Td'||op==='TD'){const n=num(a,2);if(!inText||!n)return null;if(op==='TD')g.leading=-n[1];tm=line=shift(line,...n)}
  else if(op==='T*'){if(!inText||a.length)return null;tm=line=shift(line,0,-g.leading)}
  else if(op==='Tj'||op==='TJ'||op==="'"||op==='"'){
   const id=String(show++)
   if(!inText)return null
   if(op==="'"||op==='"'){tm=null;continue}
   const parts=op==='Tj'&&a.length===1&&a[0].type==='string'?a:op==='TJ'&&a.length===1&&a[0].type==='array'?a[0].value:null
   const canAdvance=parts&&g.font&&Number.isFinite(g.size)&&g.size>0&&g.tc===0&&g.tw===0&&g.tz>=20&&g.tz<=200
   if(!canAdvance||!tm){tm=null;continue}
   let units=0,visibleUnits=0,text='',simple=true
   const last=parts.findLastIndex(p=>p.type==='string'&&p.value.length)
   try {for(const [i,p] of parts.entries()){
    if(p.type==='string'){if(!p.value.length)continue;const d=decodeString(g.font,p.value);text+=d.text;units+=d.units;visibleUnits=units}
    else if(p.type==='number'&&Number.isFinite(p.value)&&Math.abs(p.value)<=1e6){units-=p.value;if(i<last&&(!text||Math.abs(p.value)>200))simple=false}
    else throw Error('Unsupported TJ')
   }}catch{tm=null;continue}
   const m=mul(g.ctm,tm),size=g.size*m[3],width=visibleUnits*g.size*m[0]*g.tz/100000
   if(simple&&text.trim()&&units>0&&units<=1e6&&visibleUnits>0&&visibleUnits<=1e6&&!g.unsafe&&!marked.some(Boolean)&&g.tr===0&&g.ts===0&&near(m[1],0)&&near(m[2],0)&&m[0]>0&&m[3]>0&&near(m[0],m[3])&&Number.isFinite(width)&&Number.isFinite(size)&&size>=1&&size<=400){
    candidates.push({id,text,x:m[4],y:m[5],size,width,font:g.font.name,fontSpec:g.font,originalUnits:units,visibleUnits,tz:g.tz,start:a[0].start,end:t.end})
   }
   tm=shift(tm,units*g.size*g.tz/100000,0)
  }else if(!['w','J','j','M','d','ri','i','m','l','c','v','y','h','re','S','s','f','F','f*','B','B*','b','b*','n','W','W*','CS','cs','SC','SCN','sc','scn','G','g','RG','rg','K','k','sh','Do','MP','DP','BX','EX'].includes(op)){
   // Unknown operator may affect graphics state; do not make assumptions.
   return null
  }
 }
 if(inText||stack.length||marked.length||operands.length)return null
 return {page,src,candidates}
}

// Remove only formerly used content refs that have no remaining inbound reference.
// This is not a general redaction tool: copies elsewhere in the PDF may still exist.
function pruneOldContents(context,old){
 const seen=new Set()
 function mentions(obj,ref,visited){
  if(obj instanceof PDFRef)return obj===ref
  if(!obj||visited.has(obj))return false
  visited.add(obj)
  if(obj instanceof PDFRawStream)return mentions(obj.dict,ref,visited)
  if(obj instanceof PDFDict)return obj.entries().some(([,v])=>mentions(v,ref,visited))
  if(obj instanceof PDFArray){for(let i=0;i<obj.size();i++)if(mentions(obj.get(i),ref,visited))return true}
  return false
 }
 function visit(obj){
  if(obj instanceof PDFRef){
   if(seen.has(obj))return
   seen.add(obj)
   const content=context.lookup(obj)
   if(!(content instanceof PDFRawStream)&&!(content instanceof PDFArray))return
   if(context.enumerateIndirectObjects().some(([r,v])=>r!==obj&&mentions(v,obj,new Set())))return
   if(Object.values(context.trailerInfo).some(v=>mentions(v,obj,new Set())))return
   context.delete(obj)
   if(content instanceof PDFArray)for(let i=0;i<content.size();i++)visit(content.get(i))
  }else if(obj instanceof PDFArray)for(let i=0;i<obj.size();i++)visit(obj.get(i))
 }
 visit(old)
}
// Consecutive runs may be merged only across text positioning instructions.
// Every original advance will still be applied after replacement, so subsequent
// glyphs, form fields, images, vector graphics and neighboring runs do not move.
function joinable(data,a,b){
 if(!a||!b||Number(b.id)!==Number(a.id)+1||b.start<a.end||a.fontSpec!==b.fontSpec||Math.abs(a.size-b.size)>.001||a.tz!==b.tz||Math.abs(a.y-b.y)>.05)return false
 const gap=(b.x-a.x-a.width)/a.size;if(gap<-.15||gap>.32||b.x<=a.x)return false
 try{const tokens=lex(data.src.slice(a.end,b.start));let args=[];for(const t of tokens){if(t.type!=='word'){args.push(t);continue}if(t.value==='Td'&&!num(args,2)||t.value==='Tm'&&!num(args,6)||!['Td','Tm'].includes(t.value))return false;args=[]}return args.length===0}catch{return false}
}
export async function analyzeNative(bytes,pageIndex){
 try {
  const target=await PDFDocument.load(bytes)
  const data=inspectPage(target,pageIndex)
  return data?.candidates.map((c,i)=>({id:c.id,text:c.text,x:c.x,y:c.y,size:c.size,width:c.width,font:c.font,next:joinable(data,c,data.candidates[i+1])?data.candidates[i+1].id:null}))??[]
 }catch{return []}
}

export async function replaceNative(bytes,pageIndex,id,text){
 if(typeof text!=='string'||text.length>300||!text.trim())throw Error('Enter replacement text (up to 300 characters).')
 const target=await PDFDocument.load(bytes)
 const data=inspectPage(target,pageIndex),parts=String(id).split('+')
 if(!data||parts.length>32||parts.some(x=>!/^\d+$/.test(x)))throw Error('This text uses PDF features that cannot be edited safely.')
 const hits=parts.map(part=>data.candidates.find(c=>c.id===part)),hit=hits[0],last=hits.at(-1)
 if(hits.some(x=>!x)||hits.slice(1).some((b,i)=>!joinable(data,hits[i],b)))throw Error('This text uses PDF features that cannot be edited safely.')
 const enc=encoding(hit.fontSpec,text)
 if(text===hits.map(c=>c.text).join(''))return bytes.slice()
 // Keep the original text position and advance, including kerning in an original TJ.
 // If a longer replacement would overlap adjacent content, narrow it to the old span.
 const spanUnits=(last.x+last.width-hit.x)*100000/(hit.size*hit.tz)
 const fit=hits.length===1?Math.min(hit.originalUnits,spanUnits):spanUnits
 const scale=Math.min(hit.tz,fit/enc.units*hit.tz)
 if(!Number.isFinite(scale)||scale<Math.min(50,hit.tz*.5))throw Error('The replacement is too long to fit the original text area.')
 const decimal=n=>n.toFixed(7).replace(/\.?0+$/,'')||'0'
 const stretch=Number(scale.toFixed(7)),adjust=enc.units-hit.originalUnits*hit.tz/stretch
 let replacement='['+hexBytes(enc.bytes)+' '+decimal(adjust)+'] TJ'
 if(stretch!==hit.tz)replacement=decimal(stretch)+' Tz '+replacement+' '+decimal(hit.tz)+' Tz'
 let src=data.src
 // Remove every selected original string, preserving its advance. This is native
 // text replacement, not a graphic overlay. Later positioning commands stay intact.
 for(let i=hits.length-1;i>=0;i--){const c=hits[i],op=i===0?replacement:'['+decimal(-c.originalUnits)+'] TJ';src=src.slice(0,c.start)+op+src.slice(c.end)}
 // Copy on write: a Contents stream or array can be shared by multiple pages.
 // The existing object may still be reachable elsewhere; only this page receives newly authored content.
 const previous=data.page.node.get(key('Contents'))
 data.page.node.set(key('Contents'),target.context.register(target.context.flateStream(stringToBytes(src))))
 pruneOldContents(target.context,previous)
 return target.save({updateFieldAppearances:false})
}
