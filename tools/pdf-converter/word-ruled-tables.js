// Recover editable grids only from orthogonal, actually painted source paths.
// Cells may be separate rectangles, stroked line segments, or very thin filled
// rectangles (common in exported office PDFs). Never use a curved path's bbox.
const EPS=1.5
const near=(a,b)=>Math.abs(a-b)<=EPS
const eq=(a,b)=>a.length===b.length&&a.every((x,i)=>near(x,b[i]))

function paths(data,mat,pdf,sx,sy){
  if(!data||data.length>120000)return []
  const output=[];let p=[],valid=true,closed=false
  const flush=()=>{if(valid&&p.length>=2)output.push({p,closed});p=[];valid=true;closed=false}
  for(let i=0;i<data.length;){
    const op=data[i++]
    if(op===0||op===1){
      if(i+2>data.length)return []
      if(op===0)flush()
      const q=[data[i++],data[i++]];pdf.Util.applyTransform(q,mat);p.push([q[0]*sx,q[1]*sy])
    }else if(op===4){closed=true;flush()}
    else if(op===2||op===3){valid=false;i+=op===2?6:4;if(i>data.length)return []}
    else return []
  }
  flush();return output
}
function readRect(path){
  const p=path.p.slice()
  if(p.length===5&&eq(p[0],p[4]))p.pop()
  if(p.length!==4)return
  const x=p.map(q=>q[0]),y=p.map(q=>q[1]),l=Math.min(...x),r=Math.max(...x),t=Math.min(...y),b=Math.max(...y)
  if(![l,r,t,b].every(Number.isFinite)||r-l<.12||b-t<.12)return
  for(let i=0;i<4;i++){const j=(i+1)%4;if((Math.abs(x[i]-x[j])<.08)===(Math.abs(y[i]-y[j])<.08))return}
  if(new Set(p.map(([x,y])=>(Math.abs(x-l)<.12?0:1)+2*(Math.abs(y-t)<.12?0:1))).size!==4)return
  return {l,r,t,b}
}
function addSegment(hs,vs,a,b){
  if(!a.every(Number.isFinite)||!b.every(Number.isFinite))return
  const dx=Math.abs(a[0]-b[0]),dy=Math.abs(a[1]-b[1])
  if(dx>=5&&dy<.35)hs.push({at:(a[1]+b[1])/2,from:Math.min(a[0],b[0]),to:Math.max(a[0],b[0])})
  if(dy>=5&&dx<.35)vs.push({at:(a[0]+b[0])/2,from:Math.min(a[1],b[1]),to:Math.max(a[1],b[1])})
}
function mergeSegments(list){
  const bins=[]
  for(const s of list.sort((a,b)=>a.at-b.at)){
    const last=bins.at(-1)
    if(last&&near(last.at,s.at)){last.intervals.push([s.from,s.to])}
    else bins.push({at:s.at,intervals:[[s.from,s.to]]})
  }
  for(const b of bins){
    const merged=[]
    for(const [a,z] of b.intervals.sort((a,b)=>a[0]-b[0])){
      const last=merged.at(-1)
      if(last&&a<=last[1]+EPS)last[1]=Math.max(last[1],z);else merged.push([a,z])
    }
    b.intervals=merged
  }
  return bins
}
const covered=(bin,a,b=a)=>bin.intervals.some(([from,to])=>a>=from-EPS&&b<=to+EPS)

function rectangularCells(hs,vs){
  const hh=mergeSegments(hs),vv=mergeSegments(vs),bands=new Map(),boxes=[]
  // Bounded reconstruction for very dense engineering drawings.
  if(hh.length*vv.length>1000000||hh.length>1200||vv.length>1000)return boxes
  for(const x of vv){
    for(const [top,bottom] of x.intervals){
      let prev=-1
      for(let i=0;i<hh.length;i++){
        const y=hh[i]
        if(y.at<top-EPS)continue
        if(y.at>bottom+EPS)break
        if(!covered(y,x.at))continue
        if(prev>=0&&y.at-hh[prev].at>=5){
          const key=prev+':'+i
          let band=bands.get(key)
          if(!band)bands.set(key,band={a:prev,b:i,x:[]})
          if(!near(band.x.at(-1),x.at))band.x.push(x.at)
        }
        prev=i
      }
    }
  }
  for(const band of bands.values()){
    const top=hh[band.a],bottom=hh[band.b],xs=band.x.sort((a,b)=>a-b)
    for(let i=1;i<xs.length;i++)if(xs[i]-xs[i-1]>=6&&covered(top,xs[i-1],xs[i])&&covered(bottom,xs[i-1],xs[i])){
      boxes.push({l:xs[i-1],r:xs[i],t:top.at,b:bottom.at})
      if(boxes.length>6000)return []
    }
  }
  return boxes
}

async function rectangles(page,pdf,vp,sx,sy){
  const ops=await page.getOperatorList(),O=pdf.OPS,boxes=[],fills=[],hs=[],vs=[],stack=[]
  if(ops.fnArray.length>200000)return boxes
  let mat=vp.transform,fillColor="000000",opacity=1
  const stroked=new Set([O.stroke,O.closeStroke,O.fillStroke,O.eoFillStroke,O.closeFillStroke,O.closeEOFillStroke].filter(Number.isFinite))
  const filled=new Set([O.fill,O.eoFill,O.fillStroke,O.eoFillStroke,O.closeFillStroke,O.closeEOFillStroke].filter(Number.isFinite))
  for(let i=0;i<ops.fnArray.length;i++){
    const op=ops.fnArray[i],a=ops.argsArray[i]
    if(op===O.save||op===O.paintFormXObjectBegin){
      stack.push([mat,fillColor,opacity]);if(op===O.paintFormXObjectBegin&&a?.[0]?.length===6)mat=pdf.Util.transform(mat,a[0])
    }else if(op===O.restore||op===O.paintFormXObjectEnd){if(stack.length)[mat,fillColor,opacity]=stack.pop()}
    else if(op===O.transform)mat=pdf.Util.transform(mat,a)
    else if(op===O.setFillRGBColor||op===O.setFillGray){fillColor=typeof a?.[0]==="string"&&/^#[a-f0-9]{6}$/i.test(a[0])?a[0].slice(1):null}
    else if(op===O.setFillColorN||op===O.setFillColor||op===O.setFillCMYKColor||op===O.setFillTransparent)fillColor=null
    else if(op===O.setGState){for(const [key,value] of a?.[0]||[])if(key==="ca")opacity=value}
    else if(op===O.constructPath&&(stroked.has(a?.[0])||filled.has(a?.[0]))){
      const stroke=stroked.has(a[0]),fill=filled.has(a[0])
      for(const path of paths(a[1]?.[0],mat,pdf,sx,sy)){
        // A producer can paint a border as a beveled/miter-ended polygon;
        // it need not have four right angles. Require an actually filled,
        // noncurved, very narrow elongated polygon before deriving a centerline.
        if(fill&&path.p.length>=3&&path.p.length<=12){
          const xx=path.p.map(p=>p[0]),yy=path.p.map(p=>p[1]),l=Math.min(...xx),r=Math.max(...xx),t=Math.min(...yy),b=Math.max(...yy),w=r-l,h=b-t
          if([l,r,t,b].every(Number.isFinite)){
            if(w<=2.5&&w>.08&&h>=5&&h>=w*4){vs.push({at:(l+r)/2,from:t,to:b});continue}
            if(h<=2.5&&h>.08&&w>=5&&w>=h*4){hs.push({at:(t+b)/2,from:l,to:r});continue}
          }
        }
        const rect=readRect(path)
        if(rect){
          const {l,r,t,b}=rect,w=r-l,h=b-t
          if(w>=8&&h>=5){boxes.push(rect);if(fill&&fillColor&&opacity===1)fills.push({...rect,color:fillColor})}
          if(w<=2.5&&h>=5&&h>=w*3){vs.push({at:(l+r)/2,from:t,to:b});continue}
          if(h<=2.5&&w>=5&&w>=h*3){hs.push({at:(t+b)/2,from:l,to:r});continue}
        }
        if(stroke){
          const q=path.p
          for(let k=1;k<q.length;k++)addSegment(hs,vs,q[k-1],q[k])
          if(path.closed||a[0]===O.closeStroke||a[0]===O.closeFillStroke||a[0]===O.closeEOFillStroke)addSegment(hs,vs,q.at(-1),q[0])
        }
      }
      if(boxes.length>6000||hs.length+vs.length>20000)return []
    }
  }
  const inferred=rectangularCells(hs,vs)
  // Prefer grid-derived atomic cells over any containing frame, while retaining
  // fill-only cells which provide no stroked edge evidence.
  const cells=[...inferred,...boxes.filter(b=>!inferred.some(c=>near(c.t,b.t)&&near(c.b,b.b)&&c.l>=b.l-EPS&&c.r<=b.r+EPS))]
  cells.fills=fills;return cells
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
    // Discard a decorative outer rectangle covering multiple real cells.
    const atomic=unique.filter(a=>!unique.some(q=>q!==a&&q.l>=a.l-EPS&&q.r<=a.r+EPS&&q.r-q.l<a.r-a.l-EPS*2))
    let edges=[]
    function flush(){if(edges.length>=2&&edges.length<=33)lines.push({t:band.t,b:band.b,edges});edges=[]}
    for(const a of atomic){
      if(edges.length&&!near(edges.at(-1),a.l))flush()
      if(!edges.length)edges=[a.l]
      edges.push(a.r)
    }
    flush()
  }
  return lines.sort((a,b)=>a.t-b.t||a.b-b.b||a.edges[0]-b.edges[0])
}

// PDF.js may join adjacent same-font values into a single text item. Recover
// cell boundaries only at existing whitespace where the painted grid provides
// evidence of a split. Estimate glyph advances proportionally to the item's
// actual PDF width rather than treating its midpoint as a single cell.
function divideRun(p,edges,measure){
  const first=p.x,last=p.end
  if(!edges.slice(1,-1).some(x=>x>first+1&&x<last-1)||!(/\S\s+\S/.test(p.s)))return [p]
  const words=[...p.s.matchAll(/\S+/gu)]
  if(words.length<2||words.length>512)return [p]
  const width=measure(p.s,p)
  if(!(width>0))return [p]
  const pos=i=>first+(last-first)*measure(p.s.slice(0,i),p)/width
  const splits=[]
  let index=1
  for(const x of edges.slice(1,-1)){
    if(x<=first+1||x>=last-1)continue
    for(;index<words.length;index++){
      const left=words[index-1],right=words[index]
      const a=pos(left.index+left[0].length),b=pos(right.index)
      const tolerance=Math.min(3,Math.max(1,p.size*.22))
      if(b<x-tolerance)continue
      // The boundary must lie in the measured space, with a genuine
      // token on either side. Never split inside a word or at a guessed
      // punctuation mark, and don't split a trailing oversize word.
      if(a<=x+tolerance&&b>=x-tolerance&&
          pos(left.index)<x-2&&pos(right.index+right[0].length)>x+2){
        splits.push(right.index);index++
      }
      break
    }
  }
  if(!splits.length)return [p]
  return [0,...splits].map((i,n)=>{
    const j=splits[n]??p.s.length
    return {...p,s:p.s.slice(i,j),x:pos(i),end:pos(j)}
  })
}
function measureRuns(){
  let ctx
  try{ctx=globalThis.document?.createElement('canvas').getContext('2d')}catch{}
  return (s,p)=>{
    if(!ctx)return Array.from(s).length
    const f=p.font||{}
    ctx.font=(f.italic?'italic ':'')+(f.bold?'bold ':'')+(p.size||10)+'px '+JSON.stringify(f.family||'Arial')
    return ctx.measureText(s).width
  }
}

export async function illustratedTables(page,pdf,vp,sx,sy,rows){
  const tables=new Map(),diagnostics={ruledRegions:[],unmatchedRuledRegions:[]}
  tables.diagnostics=diagnostics
  if(rows.length<2)return tables
  const painted=await rectangles(page,pdf,vp,sx,sy),lines=rowBands(painted),used=new Set(),measure=measureRuns()
  const sameOutside=(a,b)=>near(a.edges[0],b.edges[0])&&near(a.edges.at(-1),b.edges.at(-1))
  for(let i=0;i<lines.length;i++){
    if(used.has(i))continue
    let first=lines[i];const rr=[first],indices=[i]
    for(let j=i+1;j<lines.length;j++){
      if(used.has(j))continue
      const n=lines[j];if(n.t>rr.at(-1).b+EPS)break
      if(near(n.t,rr.at(-1).b)&&sameOutside(first,n)){rr.push(n);indices.push(j)}
    }
    if(rr.length<2||!rr.some(r=>r.edges.length>=3))continue
    // An enclosing drawing frame can share the outer sides of a smaller grid.
    // Its tall, multi-baseline heading block is not one giant merged cell.
    // Preserve such text as separate paragraphs, while permitting conventional
    // short merged headings and genuine two-line wrapped cells.
    const heights=rr.filter(r=>r.edges.length>=3).map(r=>r.b-r.t).sort((a,b)=>a-b)
    const median=heights[Math.floor(heights.length/2)]
    const decorative=r=>r.edges.length===2&&r.b-r.t>median*1.65&&rows.filter(line=>{const y=line.y-line.size*.3;return y>=r.t&&y<r.b}).length>=3
    while(rr.length>2&&decorative(rr[0])){rr.shift();used.add(indices.shift())}
    while(rr.length>2&&decorative(rr.at(-1))){rr.pop();used.add(indices.pop())}
    first=rr[0]
    const rect={x:first.edges[0],y:first.t,r:first.edges.at(-1),b:rr.at(-1).b}
    const edges=[]
    for(const x of rr.flatMap(r=>r.edges).sort((a,b)=>a-b))if(!near(edges.at(-1),x))edges.push(x)
    const columns=edges.length-1
    if(columns>32||edges.some((v,i)=>i&&v-edges[i-1]<3)){
      diagnostics.unmatchedRuledRegions.push(rect);indices.forEach(k=>used.add(k));continue
    }
    const group=rr.map(r=>{
      const boundaries=r.edges.map(x=>edges.findIndex(v=>near(x,v)))
      const fills=r.edges.slice(0,-1).map((l,i)=>painted.fills?.findLast(q=>near(q.l,l)&&near(q.r,r.edges[i+1])&&near(q.t,r.t)&&near(q.b,r.b))?.color)
      return {cs:Array.from({length:boundaries.length-1},()=>[]),fills,spans:boundaries.slice(0,-1).map((start,i)=>({start,count:boundaries[i+1]-start})),height:r.b-r.t}
    })
    let start=-1,last=-1,ri=0,ambiguous=false
    for(let n=0;n<rows.length;n++){
      const line=rows[n],y=line.y-line.size*.3
      if(y<first.t)continue
      if(y>rr.at(-1).b)break
      while(ri+1<rr.length&&y>=rr[ri].b)ri++
      // A native flowing grid cannot share this exact vertical band with
      // independent side-by-side prose. Record the unmatched painted region
      // rather than swallowing that content or silently asserting fidelity.
      const rowEdges=rr[ri].edges
      for(const p of line.a.flatMap(p=>divideRun(p,rowEdges,measure))){
        const x=(p.x+p.end)*.5
        if(x<rowEdges[0]||x>rowEdges.at(-1)){ambiguous=true;break}
        let col=0;while(col+1<rowEdges.length-1&&x>=rowEdges[col+1])col++
        const cell=group[ri].cs[col],prev=cell.at(-1)
        cell.push(prev&&Math.abs(prev.y-p.y)>Math.min(prev.size,p.size)*.45?{...p,breakBefore:true}:p)
      }
      if(ambiguous)break
      if(start<0)start=n
      last=n
    }
    // A native grid requires positive textual evidence of multiple rows and
    // columns, not just a page frame or a series of empty boxes.
    const filled=group.filter(g=>g.cs.some(c=>c.length)).length
    const multi=group.some(g=>g.cs.length>=2&&g.cs.filter(c=>c.length).length>=Math.max(2,Math.ceil(g.cs.length/2)))
    indices.forEach(k=>used.add(k))
    if(ambiguous||start<0||tables.has(start)||filled<2||!multi){
      diagnostics.unmatchedRuledRegions.push(rect);continue
    }
    tables.set(start,{next:last+1,group,top:rect.y,bottom:rect.b,geometry:{boundaries:edges.slice(0,-1),right:edges.at(-1),hidden:[]}})
    diagnostics.ruledRegions.push(rect)
  }
  return tables
}
