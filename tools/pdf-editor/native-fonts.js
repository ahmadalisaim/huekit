// Constrained support for embedded horizontal TrueType fonts, composite or simple. Never substitute
// a font or infer a glyph from its code: only explicit unambiguous Unicode mappings.
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream } from 'pdf-lib'

const key = PDFName.of
const name = (d,k)=>{ const v=d.lookup(key(k));return v instanceof PDFName?v.decodeText():null }
const num = o=>o instanceof PDFNumber?o.asNumber():NaN
const integer = (n,low=0,high=65535)=>Number.isInteger(n)&&n>=low&&n<=high
function decoded(o,max) {
 if(!(o instanceof PDFRawStream))throw Error('Missing stream')
 const data=decodePDFRawStream(o).decode()
 if(data.length>max)throw Error('Font stream too large')
 return data
}
const allowed = ch=>/^[\u0020-\u007e\u00a0-\u024f\u1e00-\u1eff\u2010-\u2022\u2026\u2030\u2032\u2033\u20ac]$/u.test(ch)&&!/[\u00ad\u034f]/u.test(ch)&&ch.normalize('NFC')===ch

function cmap(font,codeBytes=2) {
 // Only standalone fixed-width mappings. Inherited CMaps, executable PostScript
 // other than the normal literal wrapper, vertical encodings are unsupported.
 const src=new TextDecoder('latin1').decode(decoded(font.lookup(key('ToUnicode')),2*1024*1024)).replace(/%[^\r\n]*/g,'')
 if(/\b(?:usecmap|begincidchar|begincidrange|beginnotdefchar|beginnotdefrange)\b/i.test(src)||/\/WMode\s+(?!0\b)/.test(src))throw Error('Unsupported character map')
 const space=[...src.matchAll(/(\d+)\s+begincodespacerange\s+([\s\S]*?)\s*endcodespacerange\b/g)]
 const count=codeBytes*2,spacePattern=new RegExp('^<'+('0'.repeat(count))+'>\\s+<'+('f'.repeat(count))+'>$','i');if(space.length!==1||Number(space[0][1])!==1||!spacePattern.test(space[0][2].trim()))throw Error('Unsupported character-map code space')
 const map=new Map(),claimed=new Set()
 const put=(cid,ch)=>{
  if(!integer(cid,0,codeBytes===1?255:65535)||claimed.has(cid))throw Error('Ambiguous CID')
  claimed.add(cid)
  if(allowed(ch))map.set(cid,ch)
 }
 const blocks=[...src.matchAll(/(\d+)\s+begin(bfchar|bfrange)\s+([\s\S]*?)\s*end\2\b/g)]
 const begins=[...src.matchAll(/\bbeginbf(?:char|range)\b/g)]
 const ends=[...src.matchAll(/\bendbf(?:char|range)\b/g)]
 if(!blocks.length||begins.length!==blocks.length||ends.length!==blocks.length)throw Error('Invalid character map')
 const atom=/<[0-9a-fA-F]+>|\[|\]/g
 for(const block of blocks){
  const n=Number(block[1]),body=block[3]
  if(!integer(n))throw Error('Invalid map count')
  const parts=body.match(atom)||[]
  if(body.replace(atom,'').trim())throw Error('Invalid map entries')
  let i=0
  function hex(){const s=parts[i++];if(!/^<[a-f0-9]+>$/i.test(s||''))throw Error('Expected hex');return s.slice(1,-1)}
  function cid(){const h=hex();if(h.length!==count)throw Error('Expected character code');return parseInt(h,16)}
  function unicode(){const h=hex();if(h.length%4)throw Error('Expected UTF16BE');return h}
  function ch(h){return h.length===4?String.fromCharCode(parseInt(h,16)):''}
  for(let entry=0;entry<n;entry++){
   const first=cid()
   if(block[2]==='bfchar')put(first,ch(unicode()))
   else {
    const last=cid();if(last<first)throw Error('Reversed CID range')
    if(parts[i]==='['){i++;for(let c=first;c<=last;c++)put(c,ch(unicode()));if(parts[i++]!==']')throw Error('Incomplete Unicode range')}
    else{
     const dest=unicode()
     // A multicodepoint destination (ligatures, variation selectors, etc.) is
     // never safe for direct editing, even if its CID is present in the font.
     if(dest.length!==4){for(let c=first;c<=last;c++)put(c,'');continue}
     const start=parseInt(dest,16);if(start+last-first>65535)throw Error('Invalid Unicode range')
     for(let c=first;c<=last;c++)put(c,String.fromCharCode(start+c-first))
    }
   }
  }
  if(i!==parts.length)throw Error('Extra map tokens')
 }
 return map
}
function widths(cid) {
 const explicit=cid.lookup(key('W'))
 const fallback=cid.has(key('DW'))?num(cid.lookup(key('DW'))):1000
 const width=new Map()
 const good=n=>Number.isFinite(n)&&n>=0&&n<=5000
 if(!good(fallback)||!(explicit instanceof PDFArray))throw Error('Missing safe CID width table')
 const put=(i,w)=>{if(!integer(i)||!good(w)||width.has(i))throw Error('Invalid CID width');width.set(i,w)}
 for(let i=0;i<explicit.size();){
  const first=num(explicit.lookup(i++));if(!integer(first))throw Error('Invalid CID')
  const second=explicit.lookup(i++)
  if(second instanceof PDFArray){if(!second.size()||first+second.size()-1>65535)throw Error('Invalid width sequence');for(let j=0;j<second.size();j++)put(first+j,num(second.lookup(j)))}
  else {const last=num(second),w=num(explicit.lookup(i++));if(!integer(last,first))throw Error('Invalid width range');for(let c=first;c<=last;c++)put(c,w)}
 }
 return c=>width.get(c)??fallback
}
function glyphs(cid) {
 const descriptor=cid.lookup(key('FontDescriptor'))
 if(!(descriptor instanceof PDFDict)||descriptor.has(key('FontFile'))||descriptor.has(key('FontFile3')))throw Error('Unsupported embedded font type')
 const raw=decoded(descriptor.lookup(key('FontFile2')),32*1024*1024)
 const v=new DataView(raw.buffer,raw.byteOffset,raw.byteLength)
 const version=v.getUint32(0)
 if(version!==0x00010000&&version!==0x74727565)throw Error('Not a TrueType font')
 const count=v.getUint16(4)
 if(!integer(count,1,128)||12+count*16>raw.length)throw Error('Invalid font directory')
 const tables=new Map()
 for(let i=0;i<count;i++){
  const p=12+16*i,t=String.fromCharCode(...raw.subarray(p,p+4)),off=v.getUint32(p+8),len=v.getUint32(p+12)
  if(tables.has(t)||off+len>raw.length)throw Error('Malformed font tables')
  tables.set(t,{off,len})
 }
 const head=tables.get('head'),maxp=tables.get('maxp'),loca=tables.get('loca'),glyf=tables.get('glyf')
 if(!head||head.len<54||!maxp||maxp.len<6||!loca||!glyf)throw Error('Missing glyph data')
 const total=v.getUint16(maxp.off+4),format=v.getInt16(head.off+50),stride=format===0?2:format===1?4:0
 if(!total||!stride||loca.len<(total+1)*stride)throw Error('Invalid glyph locations')
 function at(g){return stride===2?v.getUint16(loca.off+g*2)*2:v.getUint32(loca.off+g*4)}
 const id=cid.lookup(key('CIDToGIDMap'))
 const cmap=id instanceof PDFName&&id.decodeText()==='Identity'?null:decoded(id,131072)
 if(cmap&&cmap.length%2)throw Error('Invalid glyph map')
 return (c,ch)=>{
  const g=cmap?(c*2+1<cmap.length?cmap[2*c]*256+cmap[2*c+1]:0):c
  if(g<=0||g>=total)return false
  const start=at(g),end=at(g+1)
  return start<=end&&end<=glyf.len&&(end>start||/^[ \u00a0]$/u.test(ch))
 }
}
// Older PDF producers also embed single-byte subset TrueType fonts. Accept only
// directly verified glyphs in a single Macintosh cmap format 0. Symbolic fonts
// require explicit ToUnicode; nonsymbolic MacRoman fonts may use that standard
// encoding. Do not invent glyphs, infer mappings, or substitute another font.
function simpleTrueType(font){
 const des=font.lookup(key('FontDescriptor')),flags=num(des?.lookup(key('Flags'))),symbolic=!!(flags&4),nonsymbolic=!!(flags&32),enc=name(font,'Encoding')
 if(!Number.isInteger(flags)||symbolic===nonsymbolic||symbolic&&(font.has(key('Encoding'))||!font.has(key('ToUnicode')))||nonsymbolic&&enc!=='MacRomanEncoding'||des.has(key('FontFile'))||des.has(key('FontFile3')))return null
 const first=num(font.lookup(key('FirstChar'))),last=num(font.lookup(key('LastChar'))),widths=font.lookup(key('Widths'))
 if(!integer(first,0,255)||!integer(last,first,255)||!(widths instanceof PDFArray)||widths.size()!==last-first+1)return null
 const raw=decoded(des.lookup(key('FontFile2')),32*1024*1024),v=new DataView(raw.buffer,raw.byteOffset,raw.byteLength)
 if(raw.length<12||![0x00010000,0x74727565].includes(v.getUint32(0)))return null
 const count=v.getUint16(4),tables=new Map();if(!integer(count,1,128)||12+count*16>raw.length)return null
 for(let i=0;i<count;i++){const p=12+16*i,t=String.fromCharCode(...raw.subarray(p,p+4)),off=v.getUint32(p+8),len=v.getUint32(p+12);if(tables.has(t)||off+len>raw.length)return null;tables.set(t,{off,len})}
 const head=tables.get('head'),maxp=tables.get('maxp'),loca=tables.get('loca'),glyf=tables.get('glyf'),cm=tables.get('cmap'),hhea=tables.get('hhea'),hmtx=tables.get('hmtx')
 if(!head||head.len<54||!maxp||maxp.len<6||!loca||!glyf||!cm||cm.len<274||!hhea||hhea.len<36||!hmtx)return null
 const total=v.getUint16(maxp.off+4),format=v.getInt16(head.off+50),stride=format===0?2:format===1?4:0,em=v.getUint16(head.off+18),metrics=v.getUint16(hhea.off+34)
 if(!total||!stride||loca.len<(total+1)*stride||!em||metrics<1||metrics>total||hmtx.len<metrics*4+(total-metrics)*2)return null
 const o=cm.off;if(v.getUint16(o)!==0||v.getUint16(o+2)!==1||v.getUint16(o+4)!==1||v.getUint16(o+6)!==0)return null
 const sub=o+v.getUint32(o+8);if(sub<o+12||sub+262>o+cm.len||v.getUint16(sub)!==0||v.getUint16(sub+2)!==262)return null
 const at=g=>stride===2?v.getUint16(loca.off+g*2)*2:v.getUint32(loca.off+g*4)
 const mac=new TextDecoder('macintosh'),unicode=font.has(key('ToUnicode'))?cmap(font,1):new Map(Array.from({length:256},(_,c)=>[c,mac.decode(Uint8Array.of(c))]))
 const codes=new Map(),inverse=new Map(),duplicate=new Set()
 for(const [code,ch] of unicode){if(code<first||code>last||!allowed(ch))continue
  const gid=v.getUint8(sub+6+code),w=num(widths.lookup(code-first));if(!gid||gid>=total||!Number.isFinite(w)||w<=0||w>5000)continue
  const a=at(gid),b=at(gid+1),advance=v.getUint16(hmtx.off+4*Math.min(gid,metrics-1))*1000/em
  if(b<a||b>glyf.len||b===a&&!/^[ \u00a0]$/u.test(ch)||Math.abs(advance-w)>2)continue
  codes.set(code,{ch,w});if(inverse.has(ch))duplicate.add(ch);else inverse.set(ch,{code,w})
 }
 for(const ch of duplicate)inverse.delete(ch)
 if(!inverse.size)return null
 return {name:name(font,'BaseFont')||'Embedded TrueType',encode(text){let units=0;const out=[];for(const ch of text){const item=inverse.get(ch);if(!item)throw Error('The embedded font does not contain an unambiguous glyph for every replacement character.');out.push(item.code);units+=item.w}return {bytes:Uint8Array.from(out),units}},decode(bytes){let text='',units=0;for(const code of bytes){const item=codes.get(code);if(!item)throw Error('Unsupported embedded glyph.');text+=item.ch;units+=item.w}return {text,units}}}
}
export function embeddedCodec(font) {
 try{
  if(!(font instanceof PDFDict))return null
  if(name(font,'Subtype')==='TrueType')return simpleTrueType(font)
  if(name(font,'Subtype')!=='Type0'||name(font,'Encoding')!=='Identity-H')return null
  const descendants=font.lookup(key('DescendantFonts'))
  if(!(descendants instanceof PDFArray)||descendants.size()!==1)return null
  const cid=descendants.lookup(0)
  if(!(cid instanceof PDFDict)||name(cid,'Subtype')!=='CIDFontType2'||cid.has(key('W2'))||cid.has(key('DW2')))return null
  const unicode=cmap(font), width=widths(cid), exists=glyphs(cid)
  const inverse=new Map(),duplicate=new Set()
  for(const [code,ch] of unicode) {
   if(inverse.has(ch))duplicate.add(ch)
   inverse.set(ch,code)
  }
  for(const ch of duplicate)inverse.delete(ch)
  for(const [ch,c] of inverse)if(!exists(c,ch)||width(c)<=0)inverse.delete(ch)
  if(!inverse.size)return null
  return {
   name:name(font,'BaseFont')||'Embedded TrueType',
   encode(text) {
    const out=new Uint8Array(text.length*2);let units=0,i=0
    for(const ch of text){
     const c=inverse.get(ch)
     if(c===undefined)throw Error('The embedded font does not contain an unambiguous glyph for every replacement character.')
     out[i++]=c>>8;out[i++]=c&255;units+=width(c)
    }
    return {bytes:out,units}
   },
   decode(bytes) {
    if(bytes.length%2)throw Error('Malformed CID string')
    let text='',units=0
    for(let i=0;i<bytes.length;i+=2){
     const c=bytes[i]*256+bytes[i+1],ch=unicode.get(c)
     if(!ch||inverse.get(ch)!==c)throw Error('Unsupported or ambiguous embedded glyph.')
     text+=ch;units+=width(c)
    }
    return {text,units}
   }
  }
 }catch{return null}
}