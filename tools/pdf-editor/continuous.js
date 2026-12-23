// A single live edit surface travels between lightweight page slots.
export function continuousView({root,sheet,model,view,activate,locked,drawMarks}){
 const stack=document.createElement('div');stack.className='page-stack';root.append(stack)
 let rows=[],slots=[],dims=new Map(),observer,signature='',identity,active=-1,frame=0,lastTop=-1,oldZoom,oldWidth,manual=false
 const previews=new Map()
 const room=()=>Math.max(1,root.clientWidth-(innerWidth<=720?12:26))
 const sizing=(d)=>Math.max(.08,Math.min(1.45,room()/d.width))*model().zoom
 function size(s,d){const k=sizing(d);s.style.width=d.width*k+'px';s.style.height=d.height*k+'px'}
 const top=s=>s.getBoundingClientRect().top-root.getBoundingClientRect().top+root.scrollTop
 function dispose(s){const item=previews.get(s);if(!item)return;previews.delete(s);item.task?.cancel();item.canvas?.remove()}
 function reset(){
  observer?.disconnect();cancelAnimationFrame(frame);frame=0;for(const s of previews.keys())dispose(s)
  if(stack.contains(sheet))root.prepend(sheet);stack.replaceChildren();slots=[];rows=[];dims.clear();signature='';identity=null;active=-1;lastTop=-1
 }
 async function preview(s,i){
  if(!s||i===active||previews.has(s))return
  const p={};previews.set(s,p)
  try{
   const row=rows[i],{p:page,rotation}=await view(row)
   if(previews.get(s)!==p||active===i)return
   const raw=page.getViewport({scale:1,rotation});dims.set(row.id,raw)
   const anchor=slots[active],before=anchor&&top(anchor);size(s,raw)
   if(anchor&&i<active){const delta=top(anchor)-before;if(delta){root.scrollTop+=delta;lastTop=root.scrollTop}}
   const v=page.getViewport({scale:Math.min(sizing(raw),1000/Math.max(raw.width,raw.height)),rotation})
   const c=document.createElement('canvas');p.canvas=c;c.width=Math.max(1,Math.round(v.width));c.height=Math.max(1,Math.round(v.height))
   const ctx=c.getContext('2d');p.task=page.render({canvasContext:ctx,viewport:v});await p.task.promise
   if(previews.get(s)!==p||active===i)return
   ctx.setTransform(c.width/raw.width,0,0,c.height/raw.height,0,0);drawMarks(ctx,row.id);s.append(c)
  }catch{if(previews.get(s)===p)dispose(s)}
 }
 function nearest(){
  const target=root.scrollTop+Math.min(root.clientHeight*.35,220)
  let a=0,b=slots.length-1
  while(a<b){const m=(a+b)>>1;if(top(slots[m])+slots[m].offsetHeight+5<target)a=m+1;else b=m}
  return root.scrollTop>0&&root.scrollTop+root.clientHeight>=root.scrollHeight-2?slots.length-1:a
 }
 function track(){
  frame=0;if(!slots.length||locked()||root.scrollTop===lastTop)return
  lastTop=root.scrollTop;const i=nearest();if(i!==active)activate(i)
 }
 root.addEventListener('scroll',()=>{if(!frame)frame=requestAnimationFrame(track)},{passive:true})
 root.addEventListener('focusout',()=>requestAnimationFrame(track));root.addEventListener('pointerup',()=>requestAnimationFrame(track))
 function sync(row,d,follow){
  const m=model()
  if(!m.on){if(slots.length)reset();return}
  const key=m.rows.map(r=>r.id+':'+r.angle).join('|'),changed=signature!==key||identity!==m.doc
  const index=m.rows.findIndex(r=>r.id===row.id)
  if(changed){
   reset();identity=m.doc;signature=key;rows=m.rows.slice()
   observer=new IntersectionObserver(entries=>{for(const e of entries){const i=Number(e.target.dataset.slot);if(slots[i]!==e.target)continue;if(e.isIntersecting)preview(e.target,i);else dispose(e.target)}},{root,rootMargin:'160px'})
   const f=document.createDocumentFragment();slots=rows.map((r,i)=>{const s=document.createElement('div');s.className='page-slot';s.dataset.slot=i;s.setAttribute('aria-label','Page '+(i+1));size(s,d);f.append(s);return s});stack.append(f);for(const s of slots)observer.observe(s)
  }
  const prev=active,s=slots[index],resized=oldWidth!==room()||oldZoom!==m.zoom,offset=(root.scrollTop-top(s))/Math.max(s.offsetHeight,1)
  if(resized){slots.forEach((s,i)=>size(s,dims.get(rows[i].id)||d));oldWidth=room();oldZoom=m.zoom}
  active=index;dims.set(row.id,d);size(s,d);dispose(s)
  if(sheet.parentElement!==s)s.append(sheet)
  if(prev!==active&&prev>=0&&Math.abs(prev-active)<=2)preview(slots[prev],prev)
  if(!follow&&(prev!==index||changed||manual))root.scrollTop=top(s)-6
  else if(!changed&&resized)root.scrollTop=top(s)+offset*s.offsetHeight
  manual=false;lastTop=root.scrollTop
 }
 stack.addEventListener('click',e=>{const s=e.target.closest('.page-slot');if(s&&s!==slots[active]&&!locked())activate(+s.dataset.slot)})
 return {sync,reset,jump(){manual=true}}
}
