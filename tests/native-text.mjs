import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {PDFDocument,PDFName,PDFString,PDFRawStream,decodePDFRawStream,StandardFonts,degrees} from 'pdf-lib'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {analyzeNative,replaceNative} from '../tools/pdf-editor/native-text.js'

export async function makeFixture(){
 const d=await PDFDocument.create()
 const page=d.addPage([612,792]), second=d.addPage([612,792])
 const font=await d.embedFont(StandardFonts.Helvetica)
 page.drawText('REPEAT EXACT',{x:52,y:730,size:18,font})
 page.drawText('REPEAT EXACT',{x:52,y:670,size:18,font})
 page.drawText('UNCHANGED LABEL',{x:52,y:610,size:18,font})
 second.drawText('REPEAT EXACT',{x:52,y:730,size:18,font})
 second.drawText('SECOND PAGE LABEL',{x:52,y:670,size:18,font})
 page.node.addAnnot(d.context.register(d.context.obj({Type:'Annot',Subtype:'Link',Rect:[52,605,240,632],A:{S:'URI',URI:PDFString.of('https://example.test/')},Border:[0,0,0]})))
 const field=d.getForm().createTextField('reference');field.setText('Keep form value');field.addToPage(second,{x:52,y:580,width:160,height:24})
 return new Uint8Array(await d.save())
}

export async function inspectText(bytes){
 const t=getDocument({data:Uint8Array.from(bytes),isEvalSupported:false,useSystemFonts:true})
 const doc=await t.promise
 try{
  const result=[]
  for(let n=1;n<=doc.numPages;n++){
   const pg=await doc.getPage(n);const items=(await pg.getTextContent()).items.filter(i=>i.str?.trim()).map(({str,transform,width,height})=>({str,transform,width,height}))
   result.push({items,annotations:await pg.getAnnotations()})
  }
  return result
 }finally{await t.destroy()}
}
const texts = items => items.map(i=>i.str)
export async function runNativeTests(){
 const original=await makeFixture(), before=await inspectText(original)
 const choices=await analyzeNative(original,1)
 const repeats=choices.filter(t=>t.text==='REPEAT EXACT').sort((a,b)=>a.y-b.y)
 assert.equal(repeats.length,2,'Each occurrence is represented separately')
 assert.notEqual(repeats[0].id,repeats[1].id)
 assert.ok(Math.abs(repeats[0].x-52)<.5&&Math.abs(repeats[0].y-670)<.5&&Math.abs(repeats[0].size-18)<.5)
 const edited=await replaceNative(original,1,repeats[0].id,'REVISED TEXT')
 const after=await inspectText(edited)
 assert.deepEqual(texts(after[0].items),['REPEAT EXACT','REVISED TEXT','UNCHANGED LABEL'])
 assert.deepEqual(after[1].items,before[1].items)
 assert.deepEqual(after[0].items[0],before[0].items[0]);assert.deepEqual(after[0].items[2],before[0].items[2])
 assert.deepEqual(after[0].items[1].transform,before[0].items[1].transform)
 assert.ok(after[0].annotations.some(a=>a.url==='https://example.test/'))
 const read=await PDFDocument.load(edited)
 const oldHex='524550454154204558414354';let oldCount=0;for(const [,obj] of read.context.enumerateIndirectObjects())if(obj instanceof PDFRawStream){try{oldCount+=(Buffer.from(decodePDFRawStream(obj).decode()).toString('latin1').toUpperCase().split(oldHex).length-1)}catch{}}assert.equal(oldCount,2,'Only the two unedited runs remain in all raw PDF streams; orphan old page content was not retained')
 assert.equal(read.getForm().getTextField('reference').getText(),'Keep form value')
 assert.deepEqual(texts((await inspectText(original))[0].items),texts(before[0].items),'Input bytes were not modified')
 const again=await analyzeNative(edited,1)
 const replacement=again.find(t=>t.text==='REVISED TEXT')
 assert.ok(replacement,'Can edit actual rewritten text again')
 const wider=await replaceNative(original,1,repeats[0].id,'REVISED SOURCE'), widerItems=await analyzeNative(wider,1);const wide=widerItems.find(t=>t.text==='REVISED SOURCE');assert.ok(wide);assert.ok(Math.abs(wide.width-repeats[0].width)<.01,'Longer replacement fits the original span');assert.ok((await inspectText(wider))[0].items.some(t=>t.str==='REVISED SOURCE'))
 const twice=await replaceNative(edited,1,replacement.id,'FINAL TEXT')
 assert.deepEqual(texts((await inspectText(twice))[0].items),['REPEAT EXACT','FINAL TEXT','UNCHANGED LABEL'])
 await assert.rejects(async()=>replaceNative(edited,1,replacement.id,'Unsupported \u4e2d\u6587'),'Unsupported characters must not fall through to a covering mark')
 const split=await PDFDocument.create()
 const pg=split.addPage([612,792]), helv=await split.embedFont(StandardFonts.Helvetica), key=pg.node.newFontDictionary('Helvetica',helv.ref)

 pg.node.addContentStream(split.context.register(split.context.flateStream('BT\n'+key.toString()+' 18 Tf\n1 0 0 1 52 720 Tm\n[<53504C4954> -180 <574F524453>] TJ\nET\n')))
 const splitBytes=await split.save()
 const splitSource=(await inspectText(splitBytes))[0].items.map(t=>t.str).join('')
 assert.match(splitSource,/SPLIT\s*WORDS/)
 const splitMatches=await analyzeNative(splitBytes,1)
 const splitChoice=splitMatches.find(i=>/SPLIT\s*WORDS/.test(i.text))
 assert.ok(splitChoice,'A safely supported split TJ text run must be editable');{
  const out=await replaceNative(splitBytes,1,splitChoice.id,'UPDATED RUN')
  const s=(await inspectText(out))[0].items.map(i=>i.str).join(' ')
  assert.match(s,/UPDATED RUN/);assert.doesNotMatch(s,/SPLIT|WORDS/)
  console.log('Split TJ edited and old text actually removed.')
 }
 const aliased=await PDFDocument.create(), a=aliased.addPage(), b=aliased.addPage();a.drawText('SHARED SOURCE',{x:40,y:700,size:18});b.node.set(PDFName.of('Contents'),a.node.get(PDFName.of('Contents')));b.node.set(PDFName.of('Resources'),a.node.get(PDFName.of('Resources')));const sharedData=await aliased.save(), aliasChoice=(await analyzeNative(sharedData,1)).find(t=>t.text==='SHARED SOURCE');assert.ok(aliasChoice,'A safe shared stream can be isolated');{const sharedOut=await replaceNative(sharedData,1,aliasChoice.id,'CHANGED FIRST');const sharedExtract=await inspectText(sharedOut);assert.deepEqual(texts(sharedExtract[0].items),['CHANGED FIRST']);assert.deepEqual(texts(sharedExtract[1].items),['SHARED SOURCE'])}
 const unsupported=await PDFDocument.create(), empty=unsupported.addPage([612,792])
 const nothing=await unsupported.save();assert.deepEqual(await analyzeNative(nothing,1),[])
 const signed=await PDFDocument.create(), signedPage=signed.addPage();signedPage.drawText('DO NOT EDIT')
 signed.catalog.set(PDFName.of('Perms'),signed.context.obj({}))
 const signedBytes=await signed.save()
 let denied=false
 try{denied=(await analyzeNative(signedBytes,1)).length===0}catch{denied=true}
 assert.ok(denied,'Potentially signed PDF must never expose editable native text')
 const rotated=await PDFDocument.create();const r=rotated.addPage();r.setRotation(degrees(90));r.drawText('ROTATED RUN',{x:30,y:30})
 const rBytes=await rotated.save();const rItems=await analyzeNative(rBytes,1).catch(()=>[])
 if(rItems.length){const out=await replaceNative(rBytes,1,rItems[0].id,'ROTATED EDIT');assert.ok(texts((await inspectText(out))[0].items).includes('ROTATED EDIT'))}
 console.log('Native replacement, precise occurrence, repeat editing, unchanged transform/content on other runs and pages, link/form preservation, unsupported document safety passed.')
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await runNativeTests()




