import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {PDFDocument,PDFName,decodePDFRawStream} from 'pdf-lib'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {makeSimpleFixture} from './simple-font-fixture.mjs'
import {analyzeNative,replaceNative} from '../tools/pdf-editor/native-text.js'
const browser=await chromium.launch({channel:'msedge'})
let fixture
try{fixture=await makeSimpleFixture(browser)}finally{await browser.close()}
const b=fixture.bytes
const extract=async bytes=>{const task=getDocument({data:bytes.slice(),isEvalSupported:false,useSystemFonts:true}),d=await task.promise;try{return(await(await d.getPage(1)).getTextContent({disableNormalization:true})).items.filter(i=>i.str?.trim()).map(({str,transform,width})=>({str,transform,width}))}finally{await task.destroy()}}
const before=await extract(b),c=await analyzeNative(b,1)
assert.ok(c.length>=10,'All supported simple-font native operators recognized')
const first=c.find(x=>x.text==='ALPHA '&&x.y===720),second=c.find(x=>x.id===first.next)
assert.equal(second.text,'BETA')
const group=first.id+'+'+second.id
const revised=await replaceNative(b,1,group,'BETA ALPHA')
const after=await extract(revised),expected=before.find(x=>x.str.replace(/\s/g,'')==='ALPHABETA'&&x.transform[5]===720)
assert.ok(expected,'Original PDF.js merged visible item')
const updated=after.find(x=>x.str.replace(/\s/g,'')==='BETAALPHA')
assert.ok(updated,'Native replacement remains selectable');assert.equal(updated.transform[4],expected.transform[4]);assert.equal(updated.transform[5],expected.transform[5])
assert.equal(after.filter(x=>x.str.replace(/\s/g,'')==='ALPHABETA').length,1)
assert.deepEqual(after.filter(x=>x.transform[5]!==720),before.filter(x=>x.transform[5]!==720),'All other text and positions preserved')
const orig=await PDFDocument.load(b),out=await PDFDocument.load(revised),str=doc=>new TextDecoder('latin1').decode(decodePDFRawStream(doc.getPage(0).node.Contents()).decode())
assert.match(str(out),/0\.2 0\.4 0\.6 rg 40 500 230 70 re f/);assert.equal(str(orig),fixture.stream);assert.ok(!str(out).includes(fixture.stream.split('\n')[1]));assert.ok(str(out).includes(fixture.stream.split('\n')[2]))
const roman=c.find(x=>x.text==='GAMMA '&&x.y===620)
const romanResult=await replaceNative(b,1,roman.id+'+'+roman.next,'DELTA GAMMA')
assert.ok((await extract(romanResult)).some(x=>x.str.replace(/\s/g,'')==='DELTAGAMMA'))
await assert.rejects(()=>replaceNative(b,1,group,'Unsupported \u2603'),/glyph/);await assert.rejects(()=>replaceNative(b,1,group+'+'+roman.id,'ALPHA'),/cannot be edited safely/)
assert.deepEqual(await extract(b),before,'Input PDF unchanged')
console.log('PASS synthetic single-byte symbolic and MacRoman TrueType, grouped native replacement, repeated occurrences, glyph rejection, preserved vector and text positions.')
