import { illustratedTables } from './word-ruled-tables.js'
// Convert PDF text geometry into editable, flowing Word paragraphs and simple tables.
// Deliberately do not infer missing letters or emulate arbitrary graphics with text.
const escapeXml=s=>String(s??'').replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
const clamp=(v,l,h)=>Math.max(l,Math.min(v,h))
const tw=v=>Math.round(v*20)
const norm=s=>s.normalize('NFKC').replace(/\s+/g,'')
function color(args){
  if(typeof args?.[0]==='string'&&/^#[a-f\d]{6}$/i.test(args[0]))return args[0].slice(1)
  if(args?.length===3&&Array.from(args).every(x=>Number.isFinite(x)&&x>=0&&x<=1))return Array.from(args,x=>Math.round(x*255).toString(16).padStart(2,'0')).join('')
  return null
}
// Operator provenance is used only when its text stream matches the extracted text.
// Never assign colors purely by guessing from output item indices.
async function paints(page,items,pdf){
  const result=new Map()
  try{
    const ops=await page.getOperatorList(),O=pdf.OPS
    if(ops.fnArray.length>200000)return result
    let fill='000000',font='',stack=[],parts=[],at=0
    for(let i=0;i<ops.fnArray.length;i++){
      const op=ops.fnArray[i],a=ops.argsArray[i]
      if(op===O.save)stack.push([fill,font])
      else if(op===O.restore&&stack.length)[fill,font]=stack.pop()
      else if(op===O.setFont)font=a[0]
      else if(op===O.setFillRGBColor||op===O.setFillGray)fill=color(a)
      else if(op===O.setFillColorN||op===O.setFillColor||op===O.setFillCMYKColor||op===O.setFillTransparent)fill=null
      else if(op===O.showText){
        const s=norm((a?.[0]??[]).map(g=>g?.unicode??'').join(''))
        if(s){parts.push({s,start:at,end:at+s.length,fill,font});at+=s.length;if(at>2000000)return result}
      }
    }
    const ids=[...new Set(parts.map(p=>p.font).filter(Boolean))]
    if(ids.length<=256 && page.commonObjs && ids.some(id=>!page.commonObjs.has(id))){
      let timer
      try{await Promise.race([Promise.all(ids.filter(id=>!page.commonObjs.has(id)).map(id=>new Promise(resolve=>page.commonObjs.get(id,resolve,resolve)))),new Promise(resolve=>{timer=setTimeout(resolve,300)})])}finally{clearTimeout(timer)}
    }
    const a=parts.map(p=>p.s).join(''),b=items.map(i=>norm(i.str)).join('')
    if(a!==b)return result
    let p=0,k=0
    for(const i of items){
      const len=norm(i.str).length;if(!len)continue
      while(p<parts.length&&parts[p].end<=k)p++
      let q=p
      while(q+1<parts.length&&parts[q].end<k+len)q++
      if(p<parts.length&&parts.slice(p,q+1).every(x=>x.fill===parts[p].fill&&x.font===parts[p].font))result.set(i,parts[p])
      k+=len
    }
  }catch{/* Text layout can still be exported if paints are unavailable. */}
  return result
}
function fontInfo(page,id,fallback){
  let f;try{if(page.commonObjs?.has(id))f=page.commonObjs.get(id)}catch{}
  const n=String(f?.name||fallback||'').replace(/^[A-Z]{6}\+/,'')
  const bold=!!f?.bold||/bold|black|demi|heavy/i.test(n),italic=!!f?.italic||/italic|oblique/i.test(n)
  let family=n.replace(/[-, ]?(bolditalic|boldoblique|semibold|regular|roman|bold|italic|oblique|medium|book|PSMT|MT)+$/ig,'').trim()
  if(/helvetica|^sans-serif$|arial/i.test(n))family='Arial'
  else if(/times|^serif$/i.test(n))family='Times New Roman'
  else if(/courier|monospace/i.test(n))family='Courier New'
  return {family:family?.slice(0,100)||'Arial',bold,italic}
}
function run(part){
  const f=part.font
  return '<w:r><w:rPr><w:rFonts w:ascii="'+escapeXml(f.family)+'" w:hAnsi="'+escapeXml(f.family)+'"/>'+(f.bold?'<w:b/>':'')+(f.italic?'<w:i/>':'')+(part.fill?'<w:color w:val="'+part.fill+'"/>':'')+'<w:sz w:val="'+Math.round(clamp(part.size,1,400)*2)+'"/></w:rPr><w:t xml:space="preserve">'+escapeXml(part.s)+'</w:t></w:r>'
}
function runs(parts){
  let xml='',prev
  for(const p of parts){
    const space=prev&&p.x-prev.end>Math.max(1,p.size*.13)&&!/\s$/.test(prev.s)&&!/^\s/.test(p.s)
    if(p.breakBefore)xml+='<w:r><w:br/></w:r>';xml+=run(space&&!p.breakBefore?{...p,s:' '+p.s}:p);prev=p
  }
  return xml
}
function cells(row){
  const cs=[]
  for(const p of row.a){
    const c=cs.at(-1)
    if(c&&p.x-c.at(-1).end<Math.max(12,row.size*1.35))c.push(p);else cs.push([p])
  }
  return cs
}
// An accepted table is an editable native grid, including when source PDF
// rules are filled rectangles or separate fragments. Explicit borders avoid
// reliance on Word's non-printing "View Gridlines" preference.
// Collect narrow source strokes and thin filled rectangles, including grids
// built one cell at a time; don't require one page-height stroke.
async function verticalRules(page,pdf,vp,sx,sy){
  const rules=[]
  try{
    const ops=await page.getOperatorList(),O=pdf.OPS
    if(ops.fnArray.length>200000)return rules
    let mat=vp.transform,stack=[]
    for(let i=0;i<ops.fnArray.length;i++){
      const op=ops.fnArray[i],a=ops.argsArray[i]
      if(op===O.save)stack.push(mat)
      else if(op===O.restore&&stack.length)mat=stack.pop()
      else if(op===O.transform)mat=pdf.Util.transform(mat,a)
      else if(op===O.constructPath && [O.stroke,O.closeStroke,O.fill,O.eoFill,O.fillStroke,O.eoFillStroke,O.closeFillStroke,O.closeEOFillStroke].includes(a?.[0])&&a[2]?.length===4){
        const [x0,y0,x1,y1]=a[2],p=pdf.Util.applyTransform([x0,y0],mat),q=pdf.Util.applyTransform([x1,y1],mat)
        const x=(p[0]+q[0])/2*sx,y=Math.min(p[1],q[1])*sy,ww=Math.abs(p[0]-q[0])*sx,hh=Math.abs(p[1]-q[1])*sy
        if(hh>=5&&ww<=2.5)rules.push({x,y,h:hh})
      }
    }
  }catch{}
  return rules
}
function gridGeometry(group,starts,right,left,rules){
  const lo=group[0].y-group[0].size,hi=group.at(-1).y+3
  const bins=[]
  for(const l of rules){
    const from=Math.max(lo,l.y),to=Math.min(hi,l.y+l.h)
    if(to<=from)continue
    let b=bins.find(v=>Math.abs(v.x-l.x)<2)
    if(!b){b={x:l.x,ranges:[]};bins.push(b)}
    b.ranges.push([from,to])
  }
  const recurring=bins.filter(b=>{
    let total=0,end=-Infinity
    for(const [a,z] of b.ranges.sort((a,b)=>a[0]-b[0])){total+=Math.max(0,z-Math.max(a,end));end=Math.max(end,z)}
    return total>=Math.max(12,(hi-lo)*.62)
  }).map(b=>b.x)
  const closest=(x,tolerance)=>recurring.filter(v=>Math.abs(v-x)<=tolerance).sort((a,b)=>Math.abs(a-x)-Math.abs(b-x))[0]
  const first=closest(starts[0]-2,8),contentRight=Math.max(...group.map(r=>r.end))
  const last=recurring.filter(x=>x>=contentRight-2&&x>starts.at(-1)+6&&x<=right+10).sort((a,b)=>a-b)[0]
  const useSource=first!==undefined&&last!==undefined&&last>starts.at(-1)+6&&recurring.length>=3
  const boundaries=starts.map((x,i)=>useSource?(closest(x-2,8)??(x-3)):i?x-3:Math.max(left,x-3))
  return {boundaries,right:useSource?last:right,hidden:useSource?starts.map((x,i)=>i>0&&closest(x-2,8)===undefined):[]}
}
function table(group,right,starts,left,rules,explicit){
  const geometry=explicit||gridGeometry(group,starts,right,left,rules),boundaries=geometry.boundaries,tableStart=boundaries[0]
  const widths=boundaries.map((x,i)=>tw(Math.max(explicit?1:8,(boundaries[i+1]??geometry.right)-x)))
  const border=['top','left','bottom','right','insideH','insideV'].map(k=>'<w:'+k+' w:val="single" w:sz="4" w:space="0" w:color="707070"/>').join('')
  const cellBorders=(start,count)=>{const left=geometry.hidden[start],right=geometry.hidden[start+count];return left||right?'<w:tcBorders>'+(left?'<w:left w:val="nil"/>':'')+(right?'<w:right w:val="nil"/>':'')+'</w:tcBorders>':''}
  const margins='<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="60" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tblCellMar>'
  const rowProperties=r=>explicit?'<w:trPr><w:trHeight w:hRule="atLeast" w:val="'+tw(r.height)+'"/></w:trPr>':''
  const cellAlignment=(c,start,count)=>{
    if(!explicit||!c.length)return ''
    const x=boundaries[start],right=boundaries[start+count]??geometry.right,lines=[]
    for(const p of c){if(!lines.length||p.breakBefore)lines.push({l:p.x,r:p.end});else lines.at(-1).r=Math.max(lines.at(-1).r,p.end)}
    const close=(a,b)=>Math.abs(a-b)<=Math.min(5,(right-x)*.1)
    const jc=lines.every(l=>close((l.r+l.l)/2,(right+x)/2))?'center':lines.every(l=>close(l.r,right)&&l.l>x+5)?'right':'left'
    return '<w:jc w:val="'+jc+'"/>'
  }
  const cellSpacing=c=>explicit&&c.length?' w:line="'+tw(1.05*c.reduce((n,p)=>Math.max(n,p.size),0))+'" w:lineRule="exact"':''
  const cell=(c,i,r)=>{
    const {start,count}=r.spans?.[i]||{start:i,count:1},width=widths.slice(start,start+count).reduce((a,b)=>a+b,0),fill=r.fills?.[i]
    const shading=/^[a-f0-9]{6}$/i.test(fill||"")?'<w:shd w:val="clear" w:color="auto" w:fill="'+fill+'"/>' : ""
    return '<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="'+width+'"/>'+(count>1?'<w:gridSpan w:val="'+count+'"/>':'')+cellBorders(start,count)+shading+'<w:vAlign w:val="'+(explicit?'center':'top')+'"/></w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="0"'+cellSpacing(c)+'/>'+cellAlignment(c,start,count)+'</w:pPr>'+runs(c)+'</w:p></w:tc>'
  }
  return '<w:tbl><w:tblPr><w:tblW w:type="dxa" w:w="'+widths.reduce((a,b)=>a+b,0)+'"/><w:jc w:val="left"/><w:tblInd w:type="dxa" w:w="'+tw(tableStart-left)+'"/><w:tblBorders>'+border+'</w:tblBorders><w:tblLayout w:type="fixed"/>'+(explicit?margins.replaceAll('w:w="60"','w:w="20"'):margins)+'</w:tblPr><w:tblGrid>'+widths.map(w=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>'+group.map(r=>'<w:tr>'+rowProperties(r)+r.cs.map((c,i)=>cell(c,i,r)).join('')+'</w:tr>').join('')+'</w:tbl>'
}

export async function editablePage(page,content,pdf,options={}){
  const vp=page.getViewport({scale:1}),w=vp.width,h=vp.height
  const valid=i=>typeof i.str==='string'&&i.str.trim()&&i.transform?.every(Number.isFinite)
  const items=content.items.filter(valid)
  const paint=await paints(page,(options.originalItems||content.items).filter(valid),pdf),fs=new Map()
  // A scanned/rotated PDF can have a sideways baseline in the displayed page.
  // Read its dominant text direction upright, then reflow it on the displayed sheet.
  const votes=[0,0,0,0]
  for(const v of items){const m=pdf.Util.transform(vp.transform,v.transform);votes[(Math.round(Math.atan2(m[1],m[0])/(Math.PI/2))+4)%4]+=v.str.length}
  const angle=votes.indexOf(Math.max(...votes))*90
  const logical=angle?page.getViewport({scale:1,rotation:((vp.rotation||0)-angle+360)%360}):vp
  const sx=w/logical.width,sy=h/logical.height
  const pts=items.map(v=>{
    const mat=pdf.Util.transform(logical.transform,v.transform)
    const size=Math.hypot(mat[2],mat[3])||Math.abs(v.height)||10
    const px=mat[4]*sx,py=mat[5]*sy,width=Math.abs(v.width||0)*(vp.scale||1)*sx
    const id=paint.get(v)?.font||v.fontName
    if(!fs.has(id))fs.set(id,fontInfo(page,id,content.styles?.[v.fontName]?.fontFamily))
    return {s:v.str,x:px,y:py,end:px+width,size,font:fs.get(id),fill:paint.get(v)?.fill}
  }).sort((a,b)=>a.y-b.y||a.x-b.x)
  const rows=[]
  for(const p of pts){let r=rows.at(-1);if(!r||Math.abs(r.y-p.y)>clamp(Math.min(p.size,r.size)*.32,1,5)){r={a:[],y:p.y,size:p.size};rows.push(r)}r.a.push(p);r.size=Math.max(r.size,p.size)}
  let xmin=w,xmax=0
  for(const r of rows){r.a.sort((a,b)=>a.x-b.x);r.x=r.a[0].x;r.end=r.a.reduce((n,p)=>Math.max(n,p.end),0);xmin=Math.min(xmin,r.x);xmax=Math.max(xmax,r.end);r.cs=cells(r)}
  const left=clamp(xmin,0,w*.18),right=clamp(w-xmax,0,Math.min(left,w*.18))
  const top=clamp(rows.length?rows[0].y-rows[0].size:36,0,h*.25),bottom=Math.min(top,Math.max(0,h-(rows.at(-1)?.y??h)-3),h*.12)
  const margin={left,right,top,bottom}
  let body='',prevY=top,cursor=top,nativeTableCount=0
  // Anchors come from complete, repeatedly aligned rows, not individual spaces.
  // Assign long/sparse cells to the established grid by run origin. This avoids
  // splitting a table when a long value reduces the gap to its next column.
  const rules=await verticalRules(page,pdf,logical,sx,sy)
  const ruled=await illustratedTables(page,pdf,logical,sx,sy,rows)
  const positionAware=options.preservePositions||ruled.size
  // Positioned paragraphs already include the source vertical whitespace.
  // Do not reserve it again as a flow margin: Word can push a final page
  // label onto a blank sheet after a native table.
  if(positionAware)margin.bottom=0
  const match=(a,b)=>a.cs.length===b.cs.length&&a.cs.every((c,k)=>Math.abs(c[0].x-b.cs[k][0].x)<Math.max(6,b.size*.6))
  function mapRow(r,starts,sz){
    const tolerance=Math.max(9,sz*.65),cs=starts.map(()=>[])
    if(r.x<starts[0]-tolerance)return null
    for(const p of r.a){
      let k=0
      while(k+1<starts.length&&p.x>=starts[k+1]-tolerance)k++
      cs[k].push(p)
    }
    const count=cs.filter(c=>c.length).length
    // Reject prose or a lone heading. Rows with a missing cell are valid.
    if(count<1||!cs.every((c,k)=>!c.length||Math.abs(c[0].x-starts[k])<=tolerance))return null
    return {...r,cs}
  }
  function detect(i){
    const first=rows[i],limit=Math.min(rows.length,i+5)
    for(let seed=i;seed<limit;seed++){
      const anchor=rows[seed]
      if(anchor.cs.length<2||anchor.cs.length>12)continue
      const starts=anchor.cs.map(c=>c[0].x),group=[]
      let matched=0,k=i
      const pitchSamples=[];for(let n=Math.max(i+1,seed-3);n<Math.min(rows.length,seed+7);n++){if(match(anchor,rows[n-1])&&match(anchor,rows[n])){const d=rows[n].y-rows[n-1].y;if(d>anchor.size*.75&&d<=Math.max(30,anchor.size*2.7))pitchSamples.push(d)}}
      pitchSamples.sort((a,b)=>a-b);const pitch=pitchSamples[Math.floor(pitchSamples.length/2)]||anchor.size*1.65
      const maxGap=Math.max(22,pitch*1.8)
      for(;k<rows.length;k++){
        if(ruled.has(k)||k>i&&rows[k].y-rows[k-1].y>maxGap)break
        const r=mapRow(rows[k],starts,anchor.size)
        if(!r)break
        const nonempty=r.cs.map((c,index)=>c.length?index:-1).filter(index=>index>=0)
        if(nonempty.length===1){
          // A sparse continuation belongs to the table only with an established
          // adjacent column grid and regular row spacing, never a free heading.
          const nearPrevious=k>i&&rows[k].y-rows[k-1].y<=pitch*1.35
          const nearNext=k+1<rows.length&&rows[k+1].y-rows[k].y<=pitch*1.35&&!!mapRow(rows[k+1],starts,anchor.size)
          if(!(nearPrevious||nearNext)||nonempty[0]===0&&!(nearPrevious&&nearNext))break
          if(group.length&&nonempty[0]>0&&rows[k].y-rows[k-1].y<pitch*.85){const cell=group.at(-1).cs[nonempty[0]],parts=r.cs[nonempty[0]];cell.push({...parts[0],breakBefore:true},...parts.slice(1));continue}
        }
        group.push(r)
        if(match(anchor,rows[k]))matched++
      }
      if(matched>=3&&group.length>=3&&group.every(r=>r.cs.every(c=>c.reduce((n,p)=>n+p.s.length,0)<=200))&&
        (starts.length>=3||group.slice(1).some(r=>r.cs.some(c=>/\d/.test(c.map(p=>p.s).join('')))))){
        return {group,starts,next:k}
      }
    }
    return null
  }
  for(let i=0;i<rows.length;){
    const r=rows[i];let j=i+1
    const drawn=ruled.get(i)
    if(drawn){
      const gap=drawn.top-cursor
      if(gap>1)body+='<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="'+tw(gap)+'" w:lineRule="exact"/></w:pPr></w:p>'
      nativeTableCount++;body+=table(drawn.group,w-right,[],left,[],drawn.geometry)
      cursor=Math.max(cursor,drawn.top)+drawn.bottom-drawn.top;prevY=drawn.bottom;i=drawn.next;continue
    }
    const t=detect(i)
    if(t){nativeTableCount++;body+=table(t.group,w-right,t.starts,left,rules);prevY=t.group.at(-1).y;cursor=prevY;i=t.next;continue}
    const center=Math.abs((r.x+r.end)/2-w/2)<Math.max(4,w*.012)&&r.end-r.x<w*.75
    const align=center?'center':r.x>w*.55&&Math.abs(r.end-(w-right))<8?'right':'left'
    const indent=align==='left'?Math.max(0,r.x-left):0
    const lineHeight=r.size*1.12
    const gap=positionAware?Math.max(0,r.y-r.size-cursor):clamp(r.y-prevY-r.size,0,h*.3)
    let inside=runs(r.a),last=r
    j=i+1
    // Merge consecutive compatible prose lines. Preserve each line's intentional break.
    while(!positionAware&&j<rows.length&&align==='left'&&r.cs.length===1&&rows[j].cs.length===1&&Math.abs(rows[j].size-r.size)<.4&&Math.abs(rows[j].x-r.x)<3&&rows[j].y-last.y<r.size*1.5&&rows[j].a[0].font.bold===r.a[0].font.bold){
      last=rows[j++];inside+='<w:r><w:br/></w:r>'+runs(last.a)
    }
    body+='<w:p><w:pPr><w:spacing w:before="'+tw(gap)+'" w:after="0" w:line="'+(positionAware?tw(lineHeight):240)+'" w:lineRule="'+(positionAware?'exact':'auto')+'"/><w:ind w:left="'+tw(indent)+'"/><w:jc w:val="'+align+'"/></w:pPr>'+inside+'</w:p>'
    cursor+=gap+lineHeight;prevY=last.y;i=j
  }
  const {ruledRegions,unmatchedRuledRegions}=ruled.diagnostics;const diagnostics={nativeTableCount,ruledRegions,unmatchedRuledRegions,ruledConfidence:unmatchedRuledRegions.length?'partial':ruledRegions.length?'high':'none',estimatedBodyHeight:Math.max(0,cursor-top)}
  return {w,h,margin,blank:!rows.length,body:body||'<w:p/>',diagnostics}
}
