import {zipSync,strToU8} from 'fflate'
const ns='http://schemas.openxmlformats.org'
const rel=ns+'/officeDocument/2006/relationships'
const header='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const xml=s=>strToU8(header+s)
function esc(value){return String(value).replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
const types=parts=>xml('<Types xmlns="'+ns+'/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+parts.map(([path,mime])=>'<Override PartName="/'+path+'" ContentType="application/vnd.openxmlformats-officedocument.'+mime+'+xml"/>').join('')+'</Types>')
const rels=links=>xml('<Relationships xmlns="'+ns+'/package/2006/relationships">'+links.map(([kind,path],i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+kind+'" Target="'+path+'"/>').join('')+'</Relationships>')
const archive=parts=>zipSync(parts,{level:3})
export const word=pages=>archive({
  '[Content_Types].xml':types([['word/document.xml','wordprocessingml.document.main']]),
  '_rels/.rels':rels([['officeDocument','word/document.xml']]),
  'word/document.xml':xml('<w:document xmlns:w="'+ns+'/wordprocessingml/2006/main"><w:body>'+pages.map((lines,i)=>(i?'<w:p><w:r><w:br w:type="page"/></w:r></w:p>':'')+lines.map(cells=>'<w:p><w:r><w:t xml:space="preserve">'+esc(cells.map(c=>c.s).join(' '))+'</w:t></w:r></w:p>').join('')).join('')+'<w:sectPr/></w:body></w:document>')
})
function col(n){let out='';for(n++;n;n=Math.floor((n-1)/26))out=String.fromCharCode(65+(n-1)%26)+out;return out}
export function excel(pages){
  const files={},parts=[['xl/workbook.xml','spreadsheetml.sheet.main']], links=[]
  pages.forEach((rows,i)=>{
    const path='worksheets/sheet'+(i+1)+'.xml'
    links.push(['worksheet',path]);parts.push(['xl/'+path,'spreadsheetml.worksheet'])
    // Infer physical column starts from rows that actually contain separated cells.
    const all=rows.filter(r=>r.length>1).flat().map(c=>c.x).sort((a,b)=>a-b), starts=[]
    for(const x of all)if(!starts.length||x-starts.at(-1)>10)starts.push(x)
    if(starts.length>1024)throw Error('Too many distinct columns for a reliable Excel export.')
    files['xl/'+path]=xml('<worksheet xmlns="'+ns+'/spreadsheetml/2006/main"><sheetData>'+rows.map((row,j)=>{
      let prev=-1
      return '<row r="'+(j+1)+'">'+row.map(c=>{
        let k=0
        if(starts.length&&row.length>1){let lo=0,hi=starts.length;while(lo<hi){const m=(lo+hi)>>1;if(starts[m]<c.x)lo=m+1;else hi=m}k=lo===0?0:lo===starts.length?lo-1:Math.abs(c.x-starts[lo-1])<=Math.abs(starts[lo]-c.x)?lo-1:lo}
        k=Math.max(k,prev+1);prev=k
        if(c.s.length>32767||k>=16384)throw Error('A row exceeds the Excel cell limits. Try plain text.')
        return '<c r="'+col(k)+(j+1)+'" t="inlineStr"><is><t xml:space="preserve">'+esc(c.s)+'</t></is></c>'
      }).join('')+'</row>'
    }).join('')+'</sheetData></worksheet>')
  })
  files['[Content_Types].xml']=types(parts);files['_rels/.rels']=rels([['officeDocument','xl/workbook.xml']])
  files['xl/_rels/workbook.xml.rels']=rels(links)
  files['xl/workbook.xml']=xml('<workbook xmlns="'+ns+'/spreadsheetml/2006/main" xmlns:r="'+rel+'"><sheets>'+pages.map((_,i)=>'<sheet name="Page '+(i+1)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>')
  return archive(files)
}
// Approximate reading order from positions in the rotated page viewport.
export function lines(items,viewport){
  const parts=items.filter(v=>typeof v.str==='string'&&v.str.trim()).map(v=>{
    const [x,y]=viewport.convertToViewportPoint(v.transform[4],v.transform[5])
    return {s:v.str,x,y,h:Math.max(1,v.height||10),end:x+Math.abs(v.width)}
  }).sort((a,b)=>a.y-b.y||a.x-b.x)
  const rows=[]
  for(const p of parts){let r=rows.at(-1);if(!r||Math.abs(r.y-p.y)>Math.min(5,Math.min(r.h,p.h)*.4)){r={y:p.y,h:p.h,a:[]};rows.push(r)}r.a.push(p)}
  return rows.map(({a})=>{const out=[];for(const p of a.sort((a,b)=>a.x-b.x)){const prev=out.at(-1),gap=prev?p.x-prev.end:0
    if(!prev||gap>Math.max(10,p.h*.95)){out.push({...p})}else{prev.s+=(gap>p.h*.16&&!/\s$/.test(prev.s)?' ':'')+p.s;prev.end=Math.max(prev.end,p.end)}}return out})
}