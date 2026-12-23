// Real browser-generated subset font regression. No remote network or documents.
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {PDFDocument,PDFName,PDFArray} from 'pdf-lib'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {embeddedCodec} from '../tools/pdf-editor/native-fonts.js'
import {analyzeNative,replaceNative} from '../tools/pdf-editor/native-text.js'

async function extract(bytes){
 const t=getDocument({data:Uint8Array.from(bytes),isEvalSupported:false,useSystemFonts:true})
 const d=await t.promise
 try{return (await (await d.getPage(1)).getTextContent()).items.filter(i=>i.str?.trim()).map(({str,transform,width,height})=>({str,transform,width,height}))}
 finally{await t.destroy()}
}
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'})
let bytes
try{
 const page=await browser.newPage()
 await page.setContent('<!doctype html><meta charset="utf-8"><style>p{font:20px Arial}</style><p>The original page text.</p><p>The original page text.</p><p>Unchanged text.</p><p>Alphabet available: revised text xyz ABC DEF GHI JKL MNO PQR STU VWX YZ</p>')
 bytes=new Uint8Array(await page.pdf())
}finally{await browser.close()}

const d=await PDFDocument.load(bytes)
const fonts=d.getPage(0).node.Resources().lookup(PDFName.of('Font'))
const font=fonts.keys().map(k=>fonts.lookup(k)).find(f=>String(f.lookup(PDFName.of('Subtype')))==='/Type0')
assert.ok(font,'Browser output contains a composite font')
let codec=embeddedCodec(font)
assert.ok(codec,'Browser subset font must be supported with explicit CID widths and ToUnicode')
const original='The original page text.', replacement='The revised page text.'
for(const value of [original,replacement,'ABC','xyz']){
 const encoded=codec.encode(value)
 assert.equal(encoded.bytes.length,2*value.length)
 assert.deepEqual(codec.decode(encoded.bytes),{text:value,units:encoded.units})
}
assert.throws(()=>codec.encode('Unsupported glyph \u2603'))
assert.throws(()=>codec.decode(new Uint8Array([0])))
assert.throws(()=>codec.decode(new Uint8Array([0,0])))
const cmapKey=PDFName.of('ToUnicode'), originalCmap=font.get(cmapKey)
font.delete(cmapKey);assert.equal(embeddedCodec(font),null,'No guessed Unicode encoding');font.set(cmapKey,originalCmap)
const encKey=PDFName.of('Encoding'),originalEnc=font.get(encKey)
font.set(encKey,PDFName.of('Identity-V'));assert.equal(embeddedCodec(font),null,'Vertical fonts are unsupported');font.set(encKey,originalEnc)
const cid=font.lookup(PDFName.of('DescendantFonts'),PDFArray).lookup(0), widthsKey=PDFName.of('W'), originalWidths=cid.get(widthsKey)
cid.delete(widthsKey);assert.equal(embeddedCodec(font),null,'Unknown width table is not accepted');cid.set(widthsKey,originalWidths)
const ambiguous=d.context.flateStream(new TextEncoder().encode('begincmap\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n2 beginbfchar\n<0003> <0041>\n<0003> <0042>\nendbfchar\nendcmap'))
font.set(cmapKey,d.context.register(ambiguous));assert.equal(embeddedCodec(font),null,'Conflicting mappings are never guessed');font.set(cmapKey,originalCmap)
const before=await extract(bytes)
const choices=await analyzeNative(bytes,1)
const target=choices.filter(t=>t.text===original).sort((a,b)=>a.y-b.y)
assert.equal(target.length,2,'Each native text occurrence from a real browser PDF is independently supported')
const edited=await replaceNative(bytes,1,target[0].id,replacement)
const after=await extract(edited)
assert.equal(after.filter(t=>t.str===original).length,1)
assert.equal(after.filter(t=>t.str===replacement).length,1)
const unchanged=after.find(t=>t.str==='Unchanged text.')
assert.deepEqual(unchanged,before.find(t=>t.str==='Unchanged text.'))
const position=before.filter(t=>t.str===original).sort((a,b)=>a.transform[5]-b.transform[5])[0]
assert.deepEqual(after.find(t=>t.str===replacement).transform,position.transform)
console.log('Real browser-generated embedded CID subset: exact original-text edit, independent occurrences, glyph/width/encoding checks, and unchanged geometry passed.')
