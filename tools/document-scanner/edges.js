// Conservative, bounded bright-paper detector. No ML model, network, or image persistence.
export function detectInLuma(lum,w,h){
  if(w<32||h<32||w*h!==lum.length||w>300||h>300)return null
  const n=lum.length,hist=new Uint32Array(256);let sum=0
  for(const v of lum){hist[v]++;sum+=v}
  let l=0,r=255,acc=0;while(l<255&&acc+hist[l]<n*.06)acc+=hist[l++];acc=0;while(r>l&&acc+hist[r]<n*.06)acc+=hist[r--]
  if(r-l<32)return null
  let count=0,s=0,best=-1,split=l
  for(let v=0;v<255;v++){count+=hist[v];s+=v*hist[v];if(!count||count===n)continue;const a=s/count,b=(sum-s)/(n-count),score=count*(n-count)*(a-b)**2;if(score>best){best=score;split=Math.round((a+b)/2)}}
  const seen=new Uint8Array(n),queue=new Int32Array(n),candidates=[]
  for(let seed=0;seed<n;seed++){
    if(seen[seed]||lum[seed]<split)continue
    let size=1,head=0,touch=0;const ext=[Infinity,-Infinity,-Infinity,Infinity],corners=[null,null,null,null]
    seen[seed]=1;queue[0]=seed
    while(head<size){const k=queue[head++],x=k%w,y=Math.floor(k/w),sum=x+y,diff=x-y
      if(x===0||x===w-1||y===0||y===h-1)touch++
      if(sum<ext[0]){ext[0]=sum;corners[0]=[x,y]}if(diff>ext[1]){ext[1]=diff;corners[1]=[x,y]}
      if(sum>ext[2]){ext[2]=sum;corners[2]=[x,y]}if(diff<ext[3]){ext[3]=diff;corners[3]=[x,y]}
      for(let d=0;d<4;d++){if((d===0&&!x)||(d===1&&x===w-1)||(d===2&&!y)||(d===3&&y===h-1))continue;const j=k+[-1,1,-w,w][d];if(!seen[j]&&lum[j]>=split){seen[j]=1;queue[size++]=j}}
    }
    if(touch||size<n*.14||size>n*.94)continue
    let area=0,minContrast=Infinity,good=true
    for(let i=0;i<4;i++){const a=corners[i],b=corners[(i+1)%4],c=corners[(i+2)%4],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)
      area+=a[0]*b[1]-b[0]*a[1]
      if(len<Math.min(w,h)*.15||dx*(c[1]-b[1])-dy*(c[0]-b[0])<w*h*.018){good=false;break}
      const gaps=[],step=Math.max(2,Math.min(w,h)*.015)
      for(let j=1;j<=9;j++){const t=j/10,x=a[0]+t*dx,y=a[1]+t*dy,ox=dy/len*step,oy=-dx/len*step
        const ix=Math.round(x-ox),iy=Math.round(y-oy),ex=Math.round(x+ox),ey=Math.round(y+oy)
        if(ix>=0&&ix<w&&ex>=0&&ex<w&&iy>=0&&iy<h&&ey>=0&&ey<h)gaps.push(lum[iy*w+ix]-lum[ey*w+ex])}
      gaps.sort((a,b)=>a-b);if(gaps.length<5||gaps[Math.floor(gaps.length/2)]<18){good=false;break}minContrast=Math.min(minContrast,gaps[Math.floor(gaps.length/2)])
    }
    area/=2;if(!good||area<n*.16||area>n*.95||size/area<.62||size/area>1.16)continue
    candidates.push({area,score:area*Math.min(90,minContrast),q:corners.map(([x,y])=>[x/(w-1),y/(h-1)])})
  }
  candidates.sort((a,b)=>b.score-a.score)
  if(!candidates.length||candidates[1]?.area>candidates[0].area*.55)return null
  return candidates[0].q
}
export function findPaper(source){
  const k=Math.min(1,280/Math.max(source.width,source.height)),w=Math.max(1,Math.round(source.width*k)),h=Math.max(1,Math.round(source.height*k))
  const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(source,0,0,w,h)
  const pixels=g.getImageData(0,0,w,h).data,lum=new Uint8Array(w*h)
  for(let i=0;i<lum.length;i++)lum[i]=(54*pixels[4*i]+183*pixels[4*i+1]+19*pixels[4*i+2])>>8
  const q=detectInLuma(lum,w,h);c.width=c.height=1;return q
}
