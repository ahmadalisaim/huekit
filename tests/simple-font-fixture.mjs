// Synthetic single-byte subset fixture generated from the browser's real locally
// embedded font (no document or font file is checked in). Rebuild only its cmap.
import {PDFDocument,PDFName,PDFRawStream,decodePDFRawStream} from 'pdf-lib'
import {embeddedCodec} from '../tools/pdf-editor/native-fonts.js'
const key=PDFName.of
function fontWithCmap(raw,mapping){
 const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),tables=new Map(),num=view.getUint16(4)
 for(let i=0;i<num;i++){const p=12+16*i,t=String.fromCharCode(...raw.subarray(p,p+4)),off=view.getUint32(p+8),len=view.getUint32(p+12);tables.set(t,raw.slice(off,off+len))}
 const cmap=new Uint8Array(274),c=new DataView(cmap.buffer);c.setUint16(2,1);c.setUint16(4,1);c.setUint16(6,0);c.setUint32(8,12);c.setUint16(12,0);c.setUint16(14,262)
 for(const [code,gid] of mapping){if(gid<=0||gid>=256)throw Error('Synthetic font glyph not representable');cmap[18+code]=gid}
 tables.set('cmap',cmap)
 // TrueType directory checksum calculation (head checksum uses adjustment 0).
 const head=tables.get('head');new DataView(head.buffer,head.byteOffset,head.byteLength).setUint32(8,0)
 const entries=[...tables].sort(([a],[b])=>a<b?-1:a>b?1:0),align=n=>(n+3)&~3
 let cursor=12+16*entries.length;const size=entries.reduce((n,[,b])=>n+align(b.length),cursor),result=new Uint8Array(size),out=new DataView(result.buffer)
 const checksum=(bytes)=>{let sum=0;for(let i=0;i<bytes.length;i+=4)sum=(sum+(((bytes[i]||0)<<24)|((bytes[i+1]||0)<<16)|((bytes[i+2]||0)<<8)|(bytes[i+3]||0)))>>>0;return sum}
 out.setUint32(0,view.getUint32(0));out.setUint16(4,entries.length);const power=2**Math.floor(Math.log2(entries.length));out.setUint16(6,power*16);out.setUint16(8,Math.log2(power));out.setUint16(10,entries.length*16-power*16)
 let headOff
 entries.forEach(([tag,b],i)=>{const p=12+16*i;result.set([...tag].map(x=>x.charCodeAt(0)),p);out.setUint32(p+4,checksum(b));out.setUint32(p+8,cursor);out.setUint32(p+12,b.length);result.set(b,cursor);if(tag==='head')headOff=cursor;cursor+=align(b.length)})
 out.setUint32(headOff+8,(0xb1b0afba-checksum(result))>>>0);return result
}
export async function makeSimpleFixture(browser){
 const alphabet=' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
 const tab=await browser.newPage();await tab.setContent('<!doctype html><meta charset=utf-8><p style="font:20px Arial">A '+alphabet+' A</p>');const seed=await tab.pdf();await tab.close()
 const d=await PDFDocument.load(seed),page=d.getPage(0),ctx=d.context,fonts=page.node.Resources().lookup(key('Font')),font=fonts.keys().map(k=>fonts.lookup(k)).find(f=>String(f.lookup(key('Subtype')))==='/Type0'),codec=embeddedCodec(font)
 if(!codec)throw Error('Synthetic seed font lacks verified CID encoding')
 const cid=font.lookup(key('DescendantFonts')).lookup(0),desc=cid.lookup(key('FontDescriptor')),raw=decodePDFRawStream(desc.lookup(key('FontFile2'))).decode(),gidMap=cid.lookup(key('CIDToGIDMap')),gids=gidMap instanceof PDFRawStream?decodePDFRawStream(gidMap).decode():null
 const actual=alphabet.split('').map(ch=>{const enc=codec.encode(ch),code=enc.bytes[0]*256+enc.bytes[1],gid=gids?gids[code*2]*256+gids[code*2+1]:code;return {ch,gid,width:enc.units}})
 const make=symbolic=>{
  const mapped=actual.map((a,i)=>({...a,code:symbolic?i+1:a.ch.charCodeAt(0)})),lastCode=Math.max(...mapped.map(a=>a.code)),firstCode=Math.min(...mapped.map(a=>a.code))
  const width=Array(lastCode-firstCode+1).fill(0);for(const a of mapped)width[a.code-firstCode]=a.width
  const ff=fontWithCmap(raw,mapped.map(a=>[a.code,a.gid])),descriptor=desc.clone(ctx);descriptor.set(key('Flags'),ctx.obj(symbolic?4:32));descriptor.set(key('FontFile2'),ctx.register(ctx.flateStream(ff,{Length1:ff.length})))
  const f=ctx.obj({Type:'Font',Subtype:'TrueType',BaseFont:font.lookup(key('BaseFont')),FirstChar:firstCode,LastChar:lastCode,Widths:width,FontDescriptor:ctx.register(descriptor)})
  if(symbolic){const cmap='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /SyntheticUnicode def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n'+mapped.length+' beginbfchar\n'+mapped.map(a=>'<'+a.code.toString(16).padStart(2,'0')+'> <'+a.ch.charCodeAt(0).toString(16).padStart(4,'0')+'>').join('\n')+'\nendbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend end';f.set(key('ToUnicode'),ctx.register(ctx.flateStream(new TextEncoder().encode(cmap))))}else f.set(key('Encoding'),key('MacRomanEncoding'))
  const byCh=new Map(mapped.map(a=>[a.ch,a]));return {f,ref:ctx.register(f),hex:s=>'<'+[...s].map(ch=>byCh.get(ch).code.toString(16).padStart(2,'0')).join('')+'>',width:s=>[...s].reduce((n,ch)=>n+byCh.get(ch).width,0)}
 }
 const a=make(true),b=make(false),resources=page.node.Resources()
 resources.set(key('Font'),ctx.obj({FX:a.ref,FY:b.ref}))
 // Position adjacent operators explicitly as older PDF producers commonly do.
 const line=(name,font,y,s,t)=>'BT /'+name+' 18 Tf 1 0 0 1 40 '+y+' Tm '+font.hex(s)+' Tj '+(font.width(s)*18/1000).toFixed(6)+' 0 Td ['+font.hex(t)+'] TJ ET'
 const stream=['0 0 0 rg',line('FX',a,720,'ALPHA ','BETA'),line('FX',a,680,'ALPHA ','BETA'),line('FY',b,620,'GAMMA ','DELTA'),'0.2 0.4 0.6 rg 40 500 230 70 re f','0 0 0 rg',line('FX',a,470,'TABLE ','VALUE'),'40 450 250 35 re S','40 415 250 35 re S','165 415 m 165 485 l S',line('FY',b,380,'SAME ','POSITION')].join('\n')
 page.node.set(key('Contents'),ctx.register(ctx.flateStream(new TextEncoder().encode(stream))))
 return {bytes:Uint8Array.from(await d.save({updateFieldAppearances:false})),a,b,stream}
}
