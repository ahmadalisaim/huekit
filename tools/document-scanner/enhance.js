// Estimate paper brightness from the lighter pixels in each small region.
export function enhance(a,w,h,binary=false){
 const step=Math.max(16,Math.ceil(Math.max(w,h)/32)),nx=Math.ceil(w/step),ny=Math.ceil(h/step),paper=new Float32Array(nx*ny),hist=new Uint32Array(64)
 const lum=i=>(54*a[i]+183*a[i+1]+19*a[i+2])>>8
 for(let ty=0;ty<ny;ty++)for(let tx=0;tx<nx;tx++){
  hist.fill(0);let n=0;for(let y=ty*step;y<Math.min(h,(ty+1)*step);y+=2)for(let x=tx*step;x<Math.min(w,(tx+1)*step);x+=2){hist[lum(4*(y*w+x))>>2]++;n++}
  let k=0,sum=hist[0];while(k<63&&sum<n*.82)sum+=hist[++k];paper[ty*nx+tx]=k*4+2
 }
 // Three rolling luminance rows preserve original neighbors, with O(width) extra memory.
 let prev=new Uint8Array(w),cur=new Uint8Array(w),next=new Uint8Array(w)
 const row=(dst,y)=>{for(let x=0;x<w;x++)dst[x]=lum(4*(y*w+x))}
 row(cur,0);prev.set(cur);row(next,Math.min(1,h-1))
 for(let y=0;y<h;y++){
  const gy=Math.max(0,Math.min(ny-1,(y+.5)/step-.5)),iy=Math.floor(gy),fy=gy-iy,j1=iy*nx,j2=Math.min(ny-1,iy+1)*nx
  for(let x=0;x<w;x++){const gx=Math.max(0,Math.min(nx-1,(x+.5)/step-.5)),ix=Math.floor(gx),fx=gx-ix,k=Math.min(nx-1,ix+1),bg=(1-fy)*(paper[j1+ix]*(1-fx)+paper[j1+k]*fx)+fy*(paper[j2+ix]*(1-fx)+paper[j2+k]*fx),l=cur[x],i=4*(y*w+x)
   const edge=l-(prev[x]+next[x]+cur[Math.max(0,x-1)]+cur[Math.min(w-1,x+1)])*.25
   if(binary){const ink=l+Math.min(4,edge*.18)<bg-Math.max(13,bg*.07);a[i]=a[i+1]=a[i+2]=ink?0:255}
   else{const gain=Math.max(1,Math.min(1.75,247/Math.max(1,bg))),detail=Math.max(-10,Math.min(10,.3*edge));for(let c=0;c<3;c++)a[i+c]=a[i+c]*gain+detail}
  }
  const tmp=prev;prev=cur;cur=next;next=tmp;if(y+2<h)row(next,y+2);else next.set(cur)
 }
}
