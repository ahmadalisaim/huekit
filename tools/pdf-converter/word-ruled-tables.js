// Recognize short tables only when the PDF actually paints a connected grid of
// adjacent rectangular cells. Text-only inference is still used for other tables.
const EPS=1.5
const near=(a,b)=>Math.abs(a-b)<=EPS
const eq=(a,b)=>a.length===b.length&&a.every((x,i)=>near(x,b[i]))

function readRect(data,mat,pdf,sx,sy){
  if(!data||data.length<12||data.length>16)return
  const p=[]
  for(let i=0;i<data.length;){
    const op=data[i++]
    if(op===4&&i===data.length)break
    if(op!==(p.length?1:0)||i+2>data.length)return
    const q=[data[i++],data[i++]];pdf.Util.applyTransform(q,mat);p.push([q[0]*sx,q[1]*sy])
  }
  if(p.length===5&&eq(p[0],p[4]))p.pop()
  if(p.length!==4)return
  const x=p.map(q=>q[0]),y=p.map(q=>q[1]),l=Math.min(...x),r=Math.max(...x),t=Math.min(...y),b=Math.max(...y)
  if(![l,r,t,b].every(Number.isFinite)||r-l<8||b-t<7)return
  // Four alternating, nonzero horizontal and vertical edges, not a path's loose bounding box.
  for(let i=0;i<4;i++){const j=(i+1)%4;if((Math.abs(x[i]-x[j])<.2)===(Math.abs(y[i]-y[j])<.2))return}
  if(new Set(p.map(([x,y])=>(near(x,l)?0:1)+2*(near(y,t)?0:1))).size!==4)return
  return {l,r,t,b}
}

async function rectangles(page,pdf,vp,sx,sy){
  const ops=await page.getOperatorList(),O=pdf.OPS,boxes=[],stack=[]
  if(ops.fnArray.length>200000)return boxes
  let mat=vp.transform
  const painted=new Set([O.stroke,O.closeStroke,O.fill,O.eoFill,O.fillStroke,O.eoFillStroke,O.closeFillStroke,O.closeEOFillStroke])
  for(let i=0;i<ops.fnArray.length;i++){
    const op=ops.fnArray[i],a=ops.argsArray[i]
    if(op===O.save||op===O.paintFormXObjectBegin){
      stack.push(mat);if(op===O.paintFormXObjectBegin&&a?.[0]?.length===6)mat=pdf.Util.transform(mat,a[0])
    }else if(op===O.restore||op===O.paintFormXObjectEnd){if(stack.length)mat=stack.pop()}
    else if(op===O.transform)mat=pdf.Util.transform(mat,a)
    else if(op===O.constructPath&&painted.has(a?.[0])){
      const rect=readRect(a[1]?.[0],mat,pdf,sx,sy)
      if(rect)boxes.push(rect)
      if(boxes.length>6000)return []
    }
  }
  return boxes
}

function rowBands(rects){
  const bands=[]
  for(const a of rects.sort((a,b)=>a.t-b.t||a.b-b.b||a.l-b.l)){
    let band
    for(let k=bands.length-1;k>=0&&near(bands[k].t,a.t);k--){if(near(bands[k].b,a.b)){band=bands[k];break}}
    if(!band){band={t:a.t,b:a.b,boxes:[]};bands.push(band)}
    band.boxes.push(a)
  }
  const lines=[]
  for(const band of bands){
    const cells=band.boxes.sort((a,b)=>a.l-b.l||a.r-b.r),unique=[]
    for(const a of cells){
      if(!unique.slice(-3).some(q=>near(q.l,a.l)&&near(q.r,a.r)))unique.push(a)
    }
    let edges=[]
    function flush(){if(edges.length>=3&&edges.length<=33)lines.push({t:band.t,b:band.b,edges});edges=[]}
    for(const a of unique){
      if(edges.length&&!near(edges.at(-1),a.l))flush()
      if(!edges.length)edges=[a.l]
      edges.push(a.r)
    }
    flush()
  }
  return lines
}

export async function illustratedTables(page,pdf,vp,sx,sy,rows){
  const tables=new Map()
  if(rows.length<2)return tables
  const lines=rowBands(await rectangles(page,pdf,vp,sx,sy)),used=new Set()
  for(let i=0;i<lines.length;i++){
    if(used.has(i))continue
    const first=lines[i],rr=[first],indices=[i]
    for(let j=i+1;j<lines.length;j++){
      const n=lines[j];if(n.t>rr.at(-1).b+EPS)break
      if(near(n.t,rr.at(-1).b)&&eq(first.edges,n.edges)){rr.push(n);indices.push(j)}
    }
    if(rr.length<2)continue
    const edges=first.edges,columns=edges.length-1
    const group=rr.map(r=>({cs:Array.from({length:columns},()=>[]),height:r.b-r.t}));let start=-1,last=-1,ri=0,ambiguous=false
    for(let n=0;n<rows.length;n++){
      const line=rows[n],y=line.y-line.size*.3
      if(y<first.t)continue
      if(y>rr.at(-1).b)break
      while(ri+1<rr.length&&y>=rr[ri].b)ri++
      // Never capture side-by-side prose: fall back if this band also contains
      // any text outside the grid. No text rows may be silently swallowed.
      for(const p of line.a){
        const x=(p.x+p.end)*.5
        if(x<edges[0]||x>edges.at(-1)){ambiguous=true;break}
        let col=0;while(col+1<columns&&x>=edges[col+1])col++
        const cell=group[ri].cs[col],prev=cell.at(-1)
        cell.push(prev&&Math.abs(prev.y-p.y)>Math.min(prev.size,p.size)*.45?{...p,breakBefore:true}:p)
      }
      if(ambiguous)break
      if(start<0)start=n
      last=n
    }
    if(ambiguous||start<0||tables.has(start)||group.some(g=>!g.cs.some(c=>c.length))||
       !group.some(g=>g.cs.filter(c=>c.length).length>=Math.max(2,Math.ceil(columns/2))))continue
    tables.set(start,{next:last+1,group,top:first.t,bottom:rr.at(-1).b,geometry:{boundaries:edges.slice(0,-1),right:edges.at(-1),hidden:[]}})
    indices.forEach(k=>used.add(k))
  }
  return tables
}
