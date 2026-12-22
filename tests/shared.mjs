import assert from 'node:assert/strict'
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib'
import { createEditor } from '../recolor.js'

const pdf = await PDFDocument.create()
const ctx = pdf.context
const name = PDFName.of
const img = ctx.register(ctx.flateStream(Uint8Array.from([0,0,0,30,40,50]),{
  Type:'XObject',Subtype:'Image',Width:2,Height:1,BitsPerComponent:8,ColorSpace:'DeviceRGB'
}))
const form = ctx.register(ctx.flateStream('0 g 0 0 10 10 re f /Img Do',{
  Type:'XObject',Subtype:'Form',BBox:[0,0,50,50],Resources:{XObject:{Img:img}}
}))
const res = ctx.register(ctx.obj({XObject:{Form:form}}))
const contents = ctx.register(ctx.flateStream('/Form Do'))
for(let i=0;i<2;i++){
  const page=pdf.addPage()
  page.node.set(name('Resources'),res)
  page.node.set(name('Contents'),contents)
}
const editor=createEditor([0,0,0],[255,0,0],0)
assert.ok(await editor.apply(pdf.getPage(0)))
const saved=await PDFDocument.load(await pdf.save())
const object=(resources,id)=>resources.lookup(name('XObject')).lookup(name(id))
for(const [i,page] of saved.getPages().entries()){
  const form=object(page.node.Resources(),'Form')
  const image=object(form.dict.lookup(name('Resources')),'Img')
  assert.equal(Buffer.from(decodePDFRawStream(form).decode()).toString().includes('1 0 0 rg'),i===0)
  assert.deepEqual([...decodePDFRawStream(image).decode()],[i?0:255,0,0,30,40,50])
}
console.log('Shared form and embedded image isolation passed')
