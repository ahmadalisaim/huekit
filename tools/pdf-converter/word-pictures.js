// Recover simple, isolated raster images as separate Word pictures. Complex
// masks, patterns, vector graphics and overlapping text use appearance mode.
const bbox=points=>({x:Math.min(...points.map(p=>p[0])),y:Math.min(...points.map(p=>p[1])),r:Math.max(...points.map(p=>p[0])),b:Math.max(...points.map(p=>p[1]))})
function overlaps(a,b){return a.x<b.r+.5&&a.r>b.x-.5&&a.y<b.b+.5&&a.b>b.y-.5}
function textBounds(content,vp,pdf){return content.items.filter(i=>i.str?.trim()&&i.transform?.every(Number.isFinite)).map(i=>{
  const m=pdf.Util.transform(vp.transform,i.transform),len=Math.hypot(m[0],m[1])||1,width=Math.abs(i.width||0),x=m[4],y=m[5],dx=m[0]/len*width,dy=m[1]/len*width
  return bbox([[x-m[2]*.25,y-m[3]*.25],[x+dx-m[2]*.25,y+dy-m[3]*.25],[x+m[2],y+m[3]],[x+dx+m[2],y+dy+m[3]]])
})}
export async function recoverPictures(page,content,pdf,vectorRegions=[]){
  const vp=page.getViewport({scale:1}),text=textBounds(content,vp,pdf)
  if(!text.length&&!vectorRegions.length)return {pictures:[],skipped:false}
  const O=pdf.OPS,boxes=vectorRegions.map(({bbox:b})=>({...b,w:b.r-b.x,h:b.b-b.y}));let skipped=false
  try{
    const ops=await page.getOperatorList()
    if(ops.fnArray.length>200000)return {pictures:[],skipped:true}
    let mat=vp.transform,stack=[],group=0,seen=0
    for(let i=0;i<ops.fnArray.length;i++){
      const op=ops.fnArray[i],a=ops.argsArray[i]
      if(op===O.save||op===O.paintFormXObjectBegin){
        stack.push(mat)
        if(op===O.paintFormXObjectBegin&&a?.[0]?.length===6)mat=pdf.Util.transform(mat,a[0])
      }else if(op===O.restore||op===O.paintFormXObjectEnd){if(stack.length)mat=stack.pop()}
      else if(op===O.transform&&a?.length===6)mat=pdf.Util.transform(mat,a)
      else if(op===O.beginGroup){group++}
      else if(op===O.endGroup){group=Math.max(0,group-1)}
      else if(op===O.paintImageXObject||op===O.paintInlineImageXObject){
        if(++seen>64 ){skipped=true;continue}
        const pts=[[0,0],[1,0],[0,1],[1,1]].map(p=>{pdf.Util.applyTransform(p,mat);return p}),box=bbox(pts)
        const axis=(Math.abs(mat[1])<.01&&Math.abs(mat[2])<.01)||(Math.abs(mat[0])<.01&&Math.abs(mat[3])<.01)
        const w=box.r-box.x,h=box.b-box.y
        if(group||!axis||![box.x,box.y,w,h].every(Number.isFinite)||w<8||h<8||box.x<0||box.y<0||box.r>vp.width+.01||box.b>vp.height+.01||text.some(t=>overlaps(box,t))||boxes.some(b=>overlaps(b,box))||boxes.length>=8){skipped=true;continue}
        boxes.push({...box,w,h})
      }else if([O.paintImageMaskXObject,O.paintImageXObjectRepeat,O.paintImageMaskXObjectRepeat,O.paintImageMaskXObjectGroup,O.paintInlineImageXObjectGroup].includes(op))skipped=true
    }
    if(!boxes.length)return {pictures:[],skipped}
    const scale=Math.min(2,2000/Math.max(vp.width,vp.height)),viewport=page.getViewport({scale})
    if(!Number.isFinite(scale)||scale<=0)return {pictures:[],skipped:true}
    const canvas=document.createElement('canvas'),crop=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height)
    try{
      await page.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport,background:'#fff'}).promise
      const pictures=[]
      for(const b of boxes){
        crop.width=Math.max(1,Math.round(b.w*scale));crop.height=Math.max(1,Math.round(b.h*scale))
        crop.getContext('2d',{alpha:false}).drawImage(canvas,b.x*scale,b.y*scale,b.w*scale,b.h*scale,0,0,crop.width,crop.height)
        const jpg=await new Promise(r=>crop.toBlob(r,'image/jpeg',.92))
        if(!jpg){skipped=true;continue}
        pictures.push({x:b.x,y:b.y,w:b.w,h:b.h,image:new Uint8Array(await jpg.arrayBuffer())})
      }
      return {pictures,skipped}
    }finally{canvas.width=canvas.height=crop.width=crop.height=1}
  }catch{return {pictures:[],skipped:true}}
}
