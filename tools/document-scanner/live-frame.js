import {detectInLuma} from './edges.js'

// Low light and softness are hints from a reduced frame, not capture blockers.
export function inspectLuma(lum,w,h,wantEdges=true){
  let sum=0,squares=0,lapSum=0,n=0
  const mx=Math.max(2,Math.floor(w*.12)),my=Math.max(2,Math.floor(h*.12))
  for(let y=my;y<h-my;y++)for(let x=mx;x<w-mx;x++){
    const i=y*w+x,v=lum[i],lap=lum[i-1]+lum[i+1]+lum[i-w]+lum[i+w]-4*v
    sum+=v;lapSum+=lap;squares+=lap*lap;n++
  }
  const mean=sum/Math.max(1,n),variance=squares/Math.max(1,n)-(lapSum/Math.max(1,n))**2
  const lowLight=mean<58,soft=!lowLight&&variance<58
  return {lowLight,soft,mean,variance,corners:wantEdges?detectInLuma(lum,w,h):null}
}
export function cameraFeedback(video,outline,polygon,notice,detect){
  let timer=0,active=true
  const c=document.createElement('canvas'),g=c.getContext('2d',{willReadFrequently:true})
  const tick=()=>{if(!active)return
    try{if(video.readyState>=2&&video.videoWidth&&video.videoHeight&&!document.hidden){
      const vw=video.videoWidth,vh=video.videoHeight,s=Math.min(1,240/Math.max(vw,vh)),w=Math.max(1,Math.round(vw*s)),h=Math.max(1,Math.round(vh*s))
      if(c.width!==w||c.height!==h){c.width=w;c.height=h}g.drawImage(video,0,0,w,h)
      const rgba=g.getImageData(0,0,w,h).data,lum=new Uint8Array(w*h);for(let i=0;i<lum.length;i++)lum[i]=(54*rgba[i*4]+183*rgba[i*4+1]+19*rgba[i*4+2])>>8
      const a=inspectLuma(lum,w,h,detect())
      if(a.corners){outline.setAttribute('viewBox','0 0 '+vw+' '+vh);polygon.setAttribute('points',a.corners.map(([x,y])=>x*vw+','+y*vh).join(' '));outline.style.visibility='visible'}
      else{polygon.removeAttribute('points');outline.style.visibility='hidden'}
      const msg=a.lowLight?'Low light. Add light or move closer to a window.':a.soft?'Low detail or blur. Hold still and check focus.':''
      if(notice.textContent!==msg)notice.textContent=msg;notice.hidden=!msg
    }}catch{outline.style.visibility='hidden';polygon.removeAttribute('points');notice.hidden=true}
    if(active)timer=setTimeout(tick,420)
  }
  tick();return ()=>{active=false;clearTimeout(timer);c.width=c.height=1;outline.style.visibility='hidden';polygon.removeAttribute('points');notice.textContent='';notice.hidden=true}
}
