import assert from 'node:assert/strict'
import {PDFDocument,PDFName,decodePDFRawStream} from 'pdf-lib'
import {createEditor} from '../recolor.js'

const doc=await PDFDocument.create()
const ctx=doc.context
const key=PDFName.of
const image=ctx.register(ctx.flateStream(Uint8Array.of(0,0,0),{
  Type:'XObject',Subtype:'Image',Width:1,Height:1,BitsPerComponent:8,ColorSpace:'DeviceRGB'
}))
const font=ctx.register(ctx.obj({Type:'Font',Subtype:'Type1',BaseFont:'Helvetica'}))
const resources=ctx.obj({Font:{F:font},XObject:{Img:image}})
const form=ctx.register(ctx.flateStream('BT /F 10 Tf (Nested) Tj ET /Img Do',{
  Type:'XObject',Subtype:'Form',BBox:[0,0,100,100],Resources:resources
}))
const commands=`0 g 0 0 30 30 re f
BT /F 16 Tf (Black) Tj 1 0 0 rg (Red) Tj ET
q 0 g BT /F 10 Tf [(0 g) 20 (TJ)] TJ ET 30 0 30 30 re f Q
0 g /Nested Do /Img Do
BT /F 12 Tf 1 Tr 0 G (Stroke) Tj 3 Tr (Hidden) Tj ET`
const page=doc.addPage()
page.node.set(key('Resources'),ctx.obj({Font:{F:font},XObject:{Img:image,Nested:form}}))
page.node.set(key('Contents'),ctx.register(ctx.flateStream(commands)))
const editor=createEditor([0,0,0],[0,0,255],0,{textOnly:true})
assert.ok(await editor.apply(page))
const saved=await PDFDocument.load(await doc.save())
const node=saved.getPage(0).node
const decode=s=>Buffer.from(decodePDFRawStream(s).decode()).toString('latin1')
const text=decode(node.Contents())
assert.match(text,/0 0 1 rg\s+\(Black\) Tj\s+0 g/)
assert.match(text,/0 0 1 RG\s+\(Stroke\) Tj\s+0 G/)
assert.equal(text.replace(/\n0 0 1 (rg|RG)\n(.*?)\n0 [gG]\n/g,'$2'),commands)
const objects=node.Resources().lookup(key('XObject'))
assert.match(decode(objects.lookup(key('Nested'))),/0 0 1 rg\s+\(Nested\) Tj\s+0 g/)
assert.equal(objects.get(key('Img')).toString(),image.toString())
assert.deepEqual([...decodePDFRawStream(objects.lookup(key('Img'))).decode()],[0,0,0])
assert.equal(await createEditor([255,255,255],[0,0,255],0,{textOnly:true}).apply(page),false)
console.log('Text colors, strokes, nested forms, shapes, images and backgrounds passed')
