import {strToU8, zipSync} from 'fflate'

const base='http://schemas.openxmlformats.org/'
const w=base+'wordprocessingml/2006/main', dr=base+'drawingml/2006/'
const office=base+'officeDocument/2006/relationships'
const xml=s=>strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+s)
const rels=rows=>xml('<Relationships xmlns="'+base+'package/2006/relationships">'+rows.map(([id,type,target])=>'<Relationship Id="'+id+'" Type="'+office+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>')
const number=(n,min,max)=>Math.min(max,Math.max(min,Math.round(n)))
const tiny='<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>'
const minPara='<w:p><w:pPr>'+tiny+'</w:pPr></w:p>'
function geometry(page){
  if(![page.w,page.h].every(x=>Number.isFinite(x)&&x>0))throw Error('This PDF has invalid page dimensions.')
  // Word supports a maximum page size of 22 inches. Never silently change its geometry.
  if(Math.max(page.w,page.h)>1584.01||Math.min(page.w,page.h)<1)throw Error('This PDF page size is outside the range supported by Word. Choose a page image instead.')
  const width=number(page.w*20,20,31680),height=number(page.h*20,20,31680)
  const m=page.margin||{},margin=(k,max)=>number((Number.isFinite(m[k])?m[k]:0)*20,0,max-1)
  const left=margin('left',width),top=margin('top',height)
  return '<w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="'+width+'" w:h="'+height+'"'+(width>height?' w:orient="landscape"':'')+'/><w:pgMar w:top="'+top+'" w:right="'+margin('right',width-left)+'" w:bottom="'+margin('bottom',height-top)+'" w:left="'+left+'" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>'
}
function picture(n,page,full=false){
  const cx=Math.round(page.w*12700),cy=Math.round(page.h*12700),x=Math.round((page.x||0)*12700),y=Math.round((page.y||0)*12700),title=(full?'Rendered PDF page ':'PDF picture ')+n
  // Anchor to the physical page, not the text box: no Word inline-image baseline
  // or descender can push the image down or overflow onto the following page.
  return '<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="'+(full?1:0)+'" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>'+x+'</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>'+y+'</wp:posOffset></wp:positionV><wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:wrapNone/><wp:docPr id="'+n+'" name="'+title+'" descr="'+title+'"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="'+dr+'picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="Page '+n+'.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="img'+n+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>'
}
function endSection(body,section){
  // Attach to the last paragraph if possible instead of adding paragraph height.
  const start=body.lastIndexOf('<w:p>')
  if(start>=0&&body.endsWith('</w:p>')){
    const p=body.slice(start)
    const close=p.indexOf('</w:pPr>')
    if(p.startsWith('<w:p><w:pPr>')&&close>=0)return body.slice(0,start)+p.slice(0,close)+section+p.slice(close)
    if(!p.startsWith('<w:p><w:pPr'))return body.slice(0,start)+'<w:p><w:pPr>'+section+'</w:pPr>'+p.slice(5)
  }
  return body+'<w:p><w:pPr>'+tiny+section+'</w:pPr></w:p>'
}
/** Internal API: body is sanitized WordprocessingML from the layout writer, never raw PDF text. */
export function packageWord(pages){
  if(!pages.length)throw Error('No pages to export.')
  const files={},imageRels=[],parts=[];let total=0,id=0
  function addImage(p,full=false){const n=++id;total+=p.image.byteLength;if(total>64*1024*1024)throw Error('Page images exceed 64 MB. Try a shorter PDF.');const name='media/picture-'+n+'.jpg';files['word/'+name]=[p.image,{level:0}];imageRels.push(['img'+n,'image',name]);return picture(n,p,full)}
  pages.forEach((p,i)=>{
    const section=geometry(p)
    let body=p.body||minPara
    if(p.image){
      body='<w:p><w:pPr>'+tiny+'</w:pPr>'+addImage(p,true)+'</w:p>'
    }else if(p.pictures?.length){
      const drawings=p.pictures.map(img=>addImage(img)).join('')
      // Anchor pictures to the first body paragraph of this page. In a
      // table-first page, add only a tiny anchor paragraph outside the table.
      if(body.startsWith('<w:p><w:pPr>')){const pos=body.indexOf('</w:pPr>')+8;body=body.slice(0,pos)+drawings+body.slice(pos)}
      else if(body.startsWith('<w:p>'))body='<w:p>'+drawings+body.slice(5)
      else body='<w:p><w:pPr>'+tiny+'</w:pPr>'+drawings+'</w:p>'+body
    }
    parts.push(i===pages.length-1?body+section:endSection(body,section))
  })
  files['[Content_Types].xml']=xml('<Types xmlns="'+base+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  files['_rels/.rels']=rels([['doc','officeDocument','word/document.xml']])
  if(imageRels.length)files['word/_rels/document.xml.rels']=rels(imageRels)
  files['word/document.xml']=xml('<w:document xmlns:w="'+w+'" xmlns:r="'+office+'" xmlns:wp="'+dr+'wordprocessingDrawing" xmlns:a="'+dr+'main" xmlns:pic="'+dr+'picture"><w:body>'+parts.join('')+'</w:body></w:document>')
  return zipSync(files,{level:3})
}

