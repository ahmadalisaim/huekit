import {enhance} from './enhance.js'
// Four corners are normalized source coordinates in TL, TR, BR, BL order.
export const fullPage=()=>[[0,0],[1,0],[1,1],[0,1]]
export function validQuad(q){
  return q.length===4 && q.every(([x,y])=>Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&x<=1&&y>=0&&y<=1) &&
    q.every((a,i)=>{const b=q[(i+1)%4],c=q[(i+2)%4];return (b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0])>.002})
}
export function canvas(w,h){const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c}
export function scaled(w,h,limit){const s=Math.min(1,limit/Math.max(w,h));return [Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s))]}
export function turn(src,n){if(!n)return src;const c=canvas(n%2?src.height:src.width,n%2?src.width:src.height),g=c.getContext('2d');g.translate(c.width/2,c.height/2);g.rotate(n*Math.PI/2);g.drawImage(src,-src.width/2,-src.height/2);return c}
export function pagePixels(src,q,limit=3000){
  const d=(a,b)=>Math.hypot((q[a][0]-q[b][0])*(src.width-1),(q[a][1]-q[b][1])*(src.height-1))
  return scaled(1+Math.max(d(0,1),d(3,2)),1+Math.max(d(0,3),d(1,2)),limit)
}
export function project(src,q,mode,limit=3000){
  if(!validQuad(q))throw Error('Corners must form a single page.')
  const sw=src.width,sh=src.height,p=q.map(([x,y])=>[x*(sw-1),y*(sh-1)])
  const [w,h]=pagePixels(src,q,limit),out=canvas(w,h)
  const g=out.getContext('2d'),srcG=src.getContext('2d',{willReadFrequently:true})
  const fast=q.every((v,i)=>v.every((n,j)=>n===fullPage()[i][j]))
  let img
  if(fast){g.imageSmoothingQuality='high';g.drawImage(src,0,0,w,h);if(mode==='original')return out;img=g.getImageData(0,0,w,h)}
  else{
    // Inverse homography maps each destination pixel onto the source quadrilateral.
    const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=p
    const dx1=x1-x2,dx2=x3-x2,dx3=x0-x1+x2-x3,dy1=y1-y2,dy2=y3-y2,dy3=y0-y1+y2-y3
    const det=dx1*dy2-dx2*dy1;if(!det)throw Error('Adjust the corners farther apart.')
    const u=(dx3*dy2-dx2*dy3)/det,v=(dx1*dy3-dx3*dy1)/det
    const ax=(x1-x0+u*x1)/Math.max(1,w-1),ay=(y1-y0+u*y1)/Math.max(1,w-1),az=u/Math.max(1,w-1)
    const bx=(x3-x0+v*x3)/Math.max(1,h-1),by=(y3-y0+v*y3)/Math.max(1,h-1),bz=v/Math.max(1,h-1)
    const srcData=srcG.getImageData(0,0,sw,sh).data;img=g.createImageData(w,h)
    for(let j=0,k=0;j<h;j++){let sx=x0+j*bx,sy=y0+j*by,z=1+j*bz
      for(let i=0;i<w;i++,k+=4,sx+=ax,sy+=ay,z+=az){const px=Math.max(0,Math.min(sw-1,sx/z)),py=Math.max(0,Math.min(sh-1,sy/z)),ix=Math.floor(px),iy=Math.floor(py),fx=px-ix,fy=py-iy,
        a=4*(iy*sw+ix),b=ix+1<sw?a+4:a,c=iy+1<sh?a+sw*4:a,e=ix+1<sw?c+4:c
        for(let ch=0;ch<3;ch++)img.data[k+ch]=(1-fy)*((1-fx)*srcData[a+ch]+fx*srcData[b+ch])+fy*((1-fx)*srcData[c+ch]+fx*srcData[e+ch])
        img.data[k+3]=255
      }
    }
  }
  if(mode==='smart'||mode==='bw')enhance(img.data,w,h,mode==='bw');else if(mode!=='original'){const a=img.data;let lo=0,hi=255
    if(mode==='contrast'){const hist=new Uint32Array(256);for(let i=0;i<a.length;i+=4)hist[(54*a[i]+183*a[i+1]+19*a[i+2])>>8]++;const tail=w*h*.025;let sum=0;while(lo<245&&sum+hist[lo]<tail)sum+=hist[lo++];sum=0;while(hi>lo+20&&sum+hist[hi]<tail)sum+=hist[hi--]}
    for(let i=0;i<a.length;i+=4){let l=(54*a[i]+183*a[i+1]+19*a[i+2])>>8;if(mode==='contrast')l=((l-lo)*255/(hi-lo)-128)*1.3+128;a[i]=a[i+1]=a[i+2]=l}
  }
  g.putImageData(img,0,0);return out
}
export const jpeg=(c,quality)=>new Promise((res,rej)=>c.toBlob(blob=>blob?res(blob):rej(Error('Your browser could not encode this page.')),'image/jpeg',quality))
