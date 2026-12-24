// Analyze PDF.js display-list geometry in viewport (top-left, page points)
// coordinates, not PDF raw coordinates. Painted table rules are separated from
// bounded illustration regions; ambiguous overlaps are left to appearance mode.
const TOL=1.6
const near=(a,b,t=TOL)=>Math.abs(a-b)<=t
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
const finite=a=>a.every(Number.isFinite)
const union=(a,b)=>({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),r:Math.max(a.r,b.r),b:Math.max(a.b,b.b)})
const bb=pts=>({x:Math.min(...pts.map(p=>p[0])),y:Math.min(...pts.map(p=>p[1])),r:Math.max(...pts.map(p=>p[0])),b:Math.max(...pts.map(p=>p[1]))})
const w=b=>b.r-b.x,h=b=>b.b-b.y
function gap(a,b){return Math.hypot(Math.max(0,b.x-a.r,a.x-b.r),Math.max(0,b.y-a.b,a.y-b.b))}
function intersects(a,b,epsilon=0){return a.x<b.r+epsilon&&a.r>b.x-epsilon&&a.y<b.b+epsilon&&a.b>b.y-epsilon}
function contains(a,b,epsilon=0){return b.x>=a.x-epsilon&&b.r<=a.r+epsilon&&b.y>=a.y-epsilon&&b.b<=a.b+epsilon}
function inflate(a,n,vp){return {x:Math.max(0,a.x-n),y:Math.max(0,a.y-n),r:Math.min(vp.width,a.r+n),b:Math.min(vp.height,a.b+n)}}
function transform(pdf,mat,x,y){const p=[x,y];pdf.Util.applyTransform(p,mat);return p}
function textBoxes(content,vp,pdf){return content.items.flatMap((it,index)=>{
 if(!it.str?.trim()||!it.transform?.every(Number.isFinite))return []
 const m=pdf.Util.transform(vp.transform,it.transform),length=Math.hypot(m[0],m[1])||1,dx=m[0]/length*Math.abs(it.width||0),dy=m[1]/length*Math.abs(it.width||0),x=m[4],y=m[5]
 return [{...bb([[x-m[2]*.25,y-m[3]*.25],[x+dx-m[2]*.25,y+dy-m[3]*.25],[x+m[2],y+m[3]],[x+dx+m[2],y+dy+m[3]]]),index,text:it.str}]
})}
// Current PDF.js DrawOPS: moveTo=0,lineTo=1,curveTo=2,
// quadraticCurveTo=3,closePath=4. Each painted constructPath contains
// [paint opcode, [packed subpath(s)], minMax]. Never infer a rectangle
// solely from minMax: a circle/triangle also has a rectangular minMax.
function unpack(data,mat,pdf){
 const segments=[],paths=[];let curved=false,invalid=false
 for(const raw of data||[]){
  if(!raw?.length)continue
  let pts=[],last=null,first=null
  const stop=()=>{if(pts.length>1)paths.push(pts);pts=[];last=first=null}
  for(let i=0;i<raw.length;){
   const op=raw[i++],len=op===0||op===1?2:op===2?6:op===3?4:op===4?0:-1
   if(len<0||i+len>raw.length){invalid=true;break}
   if(op===4){if(last&&first)segments.push([last,first]);if(pts.length&&last!==first)pts.push(first);stop();continue}
   const coords=[];for(let j=0;j<len;j+=2)coords.push(transform(pdf,mat,raw[i+j],raw[i+j+1]));i+=len
   if(coords.some(p=>!finite(p))){invalid=true;break}
   if(op===0){stop();first=last=coords[0];pts.push(last);continue}
   if(op===1&&last)segments.push([last,coords[0]])
   if(op===2||op===3)curved=true
   last=coords.at(-1);pts.push(...coords)
  }
  stop()
 }
 return {segments,paths,curved,invalid}
}
function rectangle(paths,curved){
 if(curved||paths.length!==1)return false
 const p=[...paths[0]]
 if(p.length===5&&near(p[0][0],p[4][0],.25)&&near(p[0][1],p[4][1],.25))p.pop()
 if(p.length!==4)return false
 const b=bb(p)
 if(w(b)<.2||h(b)<.2)return false
 for(let i=0;i<4;i++){const j=(i+1)%4;if(near(p[i][0],p[j][0],.25)===near(p[i][1],p[j][1],.25))return false}
 return new Set(p.map(([x,y])=>(near(x,b.x,Math.min(.2,w(b)/4))?0:1)+2*(near(y,b.y,Math.min(.2,h(b)/4))?0:1))).size===4
}
function straight(a,b,owner){
 if(near(a[1],b[1],.3)&&Math.abs(a[0]-b[0])>=5)return {axis:'h',at:(a[1]+b[1])/2,lo:Math.min(a[0],b[0]),hi:Math.max(a[0],b[0]),owner}
 if(near(a[0],b[0],.3)&&Math.abs(a[1]-b[1])>=5)return {axis:'v',at:(a[0]+b[0])/2,lo:Math.min(a[1],b[1]),hi:Math.max(a[1],b[1]),owner}
 return null
}
// Join adjacent collinear painted line segments. Limit size to avoid
// quadratic work on CAD-heavy pages. Owners help separate table border
// paths from shape crops, even when a filled header is painted separately.
function mergeRules(lines){
 const merged=[]
 for(const l of [...lines].sort((a,b)=>a.axis.localeCompare(b.axis)||a.at-b.at||a.lo-b.lo)){
  let hit=merged.findLast(m=>m.axis===l.axis&&near(m.at,l.at,.8)&&m.lo<=l.hi+TOL&&m.hi>=l.lo-TOL)
  if(hit){hit.lo=Math.min(hit.lo,l.lo);hit.hi=Math.max(hit.hi,l.hi);hit.owners.add(l.owner)}
  else merged.push({...l,owners:new Set([l.owner])})
 }
 return merged
}
function groups(list,join){
 const result=[],used=new Uint8Array(list.length)
 for(let i=0;i<list.length;i++){
  if(used[i])continue
  used[i]=1;const indices=[i]
  for(let k=0;k<indices.length;k++){const a=list[indices[k]];for(let j=i+1;j<list.length;j++)if(!used[j]&&join(a,list[j])){used[j]=1;indices.push(j)}}
  result.push(indices.map(j=>list[j]))
 }
 return result
}
function tableGrid(lines){
 const owners=new Set(),boxes=[];let ruleCount=0
 const merged=mergeRules(lines),cross=(a,b)=>a.axis!==b.axis&&a.lo-TOL<=b.at&&a.hi+TOL>=b.at&&b.lo-TOL<=a.at&&b.hi+TOL>=a.at
 for(const component of groups(merged,cross)){
  const hs=component.filter(l=>l.axis==='h'),vs=component.filter(l=>l.axis==='v')
  if(hs.length<2||vs.length<2||hs.length+vs.length<5)continue
  // Distinguish a real grid from a bar chart whose axes merely touch bars.
  // At least two full-width horizontals and two full-height verticals,
  // plus at least one full interior divider, must intersect each other.
  const xs=vs.map(l=>l.at),ys=hs.map(l=>l.at),b={x:Math.min(...xs),r:Math.max(...xs),y:Math.min(...ys),b:Math.max(...ys)}
  if(w(b)<8||h(b)<7)continue
  const fullH=hs.filter(l=>l.lo<=b.x+TOL&&l.hi>=b.r-TOL)
  const fullV=vs.filter(l=>l.lo<=b.y+TOL&&l.hi>=b.b-TOL)
  if(fullH.length<2||fullV.length<2||fullH.length+fullV.length<5)continue
  // Whole grid may include partial divider lines for merged cells.
  for(const l of component)for(const owner of l.owners)owners.add(owner)
  boxes.push(b);ruleCount+=component.length
 }
 return {owners,boxes,ruleCount}
}
const unsafe=()=>({complex:true,regions:[],ruleCount:0,ruleRegions:[],styledRules:false})
export async function analyzeWordGraphics(page,content,pdf){
 try{
 const vp=page.getViewport({scale:1}),O=pdf.OPS,ops=await page.getOperatorList()
 if(ops.fnArray.length>200000)return unsafe()
 const stroke=new Set([O.stroke,O.closeStroke,O.fillStroke,O.eoFillStroke,O.closeFillStroke,O.closeEOFillStroke])
 const fill=new Set([O.fill,O.eoFill,O.fillStroke,O.eoFillStroke,O.closeFillStroke,O.closeEOFillStroke])
 const text=textBoxes(content,vp,pdf),shapes=[],lines=[],stack=[],rasterBoxes=[]
 let state={mat:vp.transform,width:1,fill:'#000000',stroke:'#000000',complex:false},complex=false,nonLocal=false
 for(let i=0;i<ops.fnArray.length;i++){
  const op=ops.fnArray[i],a=ops.argsArray[i]
  if(op===O.save||op===O.paintFormXObjectBegin){stack.push({...state});if(op===O.paintFormXObjectBegin&&a?.[0]?.length===6)state.mat=pdf.Util.transform(state.mat,a[0]);continue}
  if(op===O.restore||op===O.paintFormXObjectEnd){if(stack.length)state=stack.pop();continue}
  if(op===O.transform&&a?.length===6){state.mat=pdf.Util.transform(state.mat,a);continue}
  if(op===O.setLineWidth){state.width=Number(a?.[0]);continue}
  if(op===O.setFillRGBColor||op===O.setFillGray){state.fill=a?.[0];continue}
  if(op===O.setStrokeRGBColor||op===O.setStrokeGray){state.stroke=a?.[0];continue}
  if(op===O.setFillColorN||op===O.setStrokeColorN||op===O.shadingFill){nonLocal=true;continue}
  if(op===O.beginGroup||op===O.endGroup){nonLocal=true;continue}
  if(op===O.setGState&&a?.[0]?.some?.(x=>['SMask','BM'].includes(x?.[0])&&x?.[1]!==false&&x?.[1]!=='Normal')){state.complex=true;continue}
  if(op===O.paintImageXObject||op===O.paintInlineImageXObject){
   rasterBoxes.push(bb([[0,0],[1,0],[0,1],[1,1]].map(([x,y])=>transform(pdf,state.mat,x,y))));continue
  }
  if(op!==O.constructPath||!a?.[2]||!stroke.has(a[0])&&!fill.has(a[0]))continue
  const m=state.mat,[x,y,r,b]=a[2]
  if(!finite(m)||!finite([x,y,r,b]))return unsafe()
  const rawBox=bb([[x,y],[r,y],[x,b],[r,b]].map(([xx,yy])=>transform(pdf,m,xx,yy)))
  const pen=stroke.has(a[0])?Math.max(.5,state.width*Math.max(Math.hypot(m[0],m[1]),Math.hypot(m[2],m[3]))):0
  if(!Number.isFinite(pen))return unsafe()
  const box=inflate(rawBox,pen/2,vp)
  if(w(box)<.1||h(box)<.1)continue
  const path=unpack(a[1],m,pdf),rect=rectangle(path.paths,path.curved),filled=fill.has(a[0]),stroked=stroke.has(a[0]),id=shapes.length
  if(path.invalid||state.complex)complex=true
  // Ignore a full-page white paper fill, but do not ignore colored
  // rectangles; a colored sheet may contain labels or a graph.
  const white=/^#?f{6}$/i.test(state.fill||'')||/^#fff$/i.test(state.fill||'')
  if(rect&&filled&&!stroked&&white&&w(box)>=vp.width-2&&h(box)>=vp.height-2)continue
  shapes.push({id,bbox:box,rawBox,rect,filled,stroked,white,pen,curved:path.curved,lineLike:!path.curved&&Math.min(w(rawBox),h(rawBox))<=3})
  if(shapes.length>1800)return unsafe()
  if(!path.curved&&pen<=3){
   // A narrow filled strip is often a table rule, not a drawing.
   if(filled&&Math.min(w(rawBox),h(rawBox))<=3&&Math.max(w(rawBox),h(rawBox))>=Math.max(5,Math.min(w(rawBox),h(rawBox))*5)){
    const l=w(rawBox)>h(rawBox)?straight([rawBox.x,(rawBox.y+rawBox.b)/2],[rawBox.r,(rawBox.y+rawBox.b)/2],id):straight([(rawBox.x+rawBox.r)/2,rawBox.y],[(rawBox.x+rawBox.r)/2,rawBox.b],id)
    if(l)lines.push(l)
   }else if(stroked){for(const [p,q] of path.segments){const l=straight(p,q,id);if(l)lines.push(l)}}
  }
  if(lines.length>4000)return unsafe()
 }
 // A form/report may put a large hairline frame around title text and
 // an independently complete inner table. Joining touching frame edges
 // with the inner grid produces a false oversized table bounding box.
 // Ignore the outer *unfilled decorative frame* for grid analysis only
 // when the contained lines form a substantial complete grid without it.
 // A necessary outer table border cannot pass that independent-grid test.
 const frames=new Set()
 const candidates=shapes.filter(a=>a.rect&&a.stroked&&!a.filled&&a.pen<=3&&w(a.rawBox)>=40&&h(a.rawBox)>=30).sort((a,b)=>w(b.rawBox)*h(b.rawBox)-w(a.rawBox)*h(a.rawBox))
 for(const a of candidates.slice(0,20)){
  const inside=lines.filter(l=>l.owner!==a.id&&!frames.has(l.owner)&&contains(a.rawBox,shapes[l.owner].rawBox,2))
  if(inside.length<5)continue
  const nested=tableGrid(inside)
  if(nested.boxes.some(b=>contains(a.rawBox,b,2)&&w(b)*h(b)<w(a.rawBox)*h(a.rawBox)*.88))frames.add(a.id)
 }
 const grid=tableGrid(lines.filter(l=>!frames.has(l.owner)))
 let styledRules=false
 const graphic=[]
 for(const a of shapes){
  if(frames.has(a.id))continue
  const cell=grid.boxes.find(b=>contains(b,a.rawBox,2))
  if(grid.owners.has(a.id)){
   if(a.rect&&a.filled&&!a.white&&Math.min(w(a.rawBox),h(a.rawBox))>3)styledRules=true
   continue
  }
  // Fill behind a grid row/cell: classify as table background only
  // when bounded by the grid and spanning nontrivial cell area.
  if(cell&&a.rect&&a.filled&&w(a.rawBox)>=8&&h(a.rawBox)>=7){
   if(!a.white)styledRules=true
   continue
  }
  if(!intersects(a.bbox,{x:0,y:0,r:vp.width,b:vp.height}))continue
  graphic.push(a)
 }
 if(nonLocal&&graphic.length)return {...unsafe(),ruleCount:grid.ruleCount,ruleRegions:grid.boxes,styledRules}
 if(nonLocal&&!graphic.length)complex=true
 const regions=[]
 for(const component of groups(graphic,(a,b)=>gap(a.bbox,b.bbox)<=12)){
  const bounds=component.map(a=>a.bbox).reduce(union)
  // A substantial standalone divider can be meaningful artwork too;
  // retain it as a padded narrow crop (unless it crosses live text).
  // Only ignore microscopic marks, not long printed rules.
  const isolatedRule=component.every(a=>a.lineLike)&&Math.min(w(bounds),h(bounds))<5
  if(isolatedRule&&Math.max(w(bounds),h(bounds))<20)continue
  if(!isolatedRule&&(w(bounds)<5||h(bounds)<5))continue
  let bbox=inflate(bounds,isolatedRule?3:2,vp)
  if(w(bbox)*h(bbox)>vp.width*vp.height*.58||grid.boxes.some(b=>intersects(b,bbox,-1))||rasterBoxes.some(b=>intersects(b,bbox,-1))){complex=true;continue}
  const indices=[]
  for(const t of text){
   if(contains(bbox,t,1)){indices.push(t.index);continue}
   if(intersects(bbox,t,-.2)){complex=true;continue}
   // Short chart ticks immediately beside the graphic are eligible;
   // do not scoop arbitrary nearby captions or paragraphs into pixels.
   if(t.text.trim().length<=10&&contains(inflate(bbox,9,vp),t,.5)&&gap(bounds,t)<=6){
    bbox=union(bbox,t);indices.push(t.index)
   }
  }
  if(text.some(t=>!indices.includes(t.index)&&intersects(bbox,t,-.2)))complex=true
  if(regions.some(q=>intersects(q.bbox,bbox,-.5)))complex=true
  regions.push({bbox,textIndices:indices})
  if(regions.length>8)complex=true
 }
 return {complex,regions:complex?[]:regions,ruleCount:grid.ruleCount,ruleRegions:grid.boxes,styledRules}
 }catch{return unsafe()}
}
