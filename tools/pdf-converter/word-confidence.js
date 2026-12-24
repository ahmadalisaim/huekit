// Detect prose columns by vertical overlap across a persistent gutter.
// Exclude confidently recovered native ruled tables. A few rows containing
// short values (even many rows of data) are not independent prose columns.
export function unsafeProseColumns(page,content,pdf,ruled=[]){
 const vp=page.getViewport({scale:1}),W=vp.width,rows=[]
 const points=[]
 for(const item of content.items){
  if(!item.str?.trim()||!item.transform?.every(Number.isFinite))continue
  const m=pdf.Util.transform(vp.transform,item.transform),s=Math.hypot(m[2],m[3])||Math.abs(item.height)||10,x=m[4],y=m[5],r=x+Math.abs(item.width||0)
  if(ruled.some(b=>x>=b.x-2&&r<=b.r+2&&y>=b.y-2&&y<=b.b+2))continue
  if(Math.abs(m[1])>Math.abs(m[0])*.25)continue // rotated pages retain previous handling
  points.push({x,y,r,s,str:item.str.trim()})
 }
 points.sort((a,b)=>a.y-b.y)
 for(const p of points){let row=rows.at(-1);if(!row||Math.abs(row.y-p.y)>Math.min(5,Math.max(2,p.s*.5))){row={y:p.y,p:[]};rows.push(row)}row.p.push(p)}
 if(rows.length<5)return false
 for(let g=.23;g<=.78;g+=.025){
  const cut=W*g,margin=Math.max(2,W*.006),L=[],R=[]
  for(const row of rows){
   const left=row.p.filter(p=>p.r<cut-margin),right=row.p.filter(p=>p.x>cut+margin)
   const summarize=ps=>({text:ps.map(p=>p.str).join(' '),wide:Math.max(...ps.map(p=>p.r))-Math.min(...ps.map(p=>p.x))})
   const rich=ps=>{if(!ps.length)return false;const {text,wide}=summarize(ps);return text.length>=24&&wide>W*.12&&text.split(/\s+/).length>=4}
   if(rich(left))L.push(row.y);if(rich(right))R.push(row.y)
  }
  if(L.length<5||R.length<5)continue
  const lo=Math.max(Math.min(...L),Math.min(...R)),hi=Math.min(Math.max(...L),Math.max(...R))
  const a=L.filter(y=>y>=lo-8&&y<=hi+8),b=R.filter(y=>y>=lo-8&&y<=hi+8)
  if(hi-lo>45&&a.length>=5&&b.length>=5&&Math.min(a.length,b.length)/Math.max(a.length,b.length)>=.4)return true
 }
 return false
}
