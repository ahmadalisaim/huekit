// Stable PDF surfaces belong to page slots. Only the lightweight editing overlay
// moves between them. Layout metadata is prepared before the scroll surface opens.
export function continuousView({root,sheet,model,view,activate,locked,drawMarks,hasMarks}){
 const stack=document.createElement('div');stack.className='page-stack';root.append(stack)
 let rows=[],slots=[],dims=new Map(),observer,signature='',identity,active=-1,frame=0,lastTop=-1,oldZoom,oldWidth,manual=false,prepared
 const previews=new Map(),nearby=new Set()
 const room=()=>Math.max(1,root.clientWidth-(innerWidth<=720?12:26))
 const sizing=d=>Math.max(.08,Math.min(1.45,room()/d.width))*model().zoom
 const keyOf=m=>m.rows.map(r=>r.id+':'+r.angle).join('|')
 const top=s=>s.getBoundingClientRect().top-root.getBoundingClientRect().top+root.scrollTop
 function size(s,d){const k=sizing(d);s.style.width=d.width*k+'px';s.style.height=d.height*k+'px'}
 async function prepare(){
  const m=model();if(!m.on||!m.doc)return
  const key=keyOf(m)
  if(prepared?.doc===m.doc&&prepared.key===key)return prepared.promise
  const record={doc:m.doc,key,dims:new Map()};prepared=record
  record.promise=(async()=>{
   const all=m.rows.slice()
   for(let at=0;at<all.length;at+=12){
    if(prepared!==record)return
    await Promise.all(all.slice(at,at+12).map(async r=>{const {p,rotation}=await view(r);record.dims.set(r.id,p.getViewport({scale:1,rotation}))}))
   }
   record.ready=true
  })()
  return record.promise
 }
 function dispose(s){const item=previews.get(s);if(!item)return;previews.delete(s);item.task?.cancel();item.canvas?.remove();item.marks?.remove();delete s.dataset.ready}
 function reset(keepMeta=false){
  observer?.disconnect();nearby.clear();cancelAnimationFrame(frame);frame=0;for(const s of previews.keys())dispose(s)
  if(stack.contains(sheet))root.prepend(sheet);stack.replaceChildren();slots=[];rows=[];dims.clear();signature='';identity=null;active=-1;lastTop=-1
  if(!keepMeta)prepared=null
 }
 function paintStatic(s,i){
  const item=previews.get(s),row=rows[i];if(!item||!row)return
  if(i===active||!hasMarks(row.id)){item.marks?.remove();item.marks=null;return}
  const d=dims.get(row.id);if(!d)return
  const k=Math.min(sizing(d),1400/Math.max(d.width,d.height)),c=item.marks||document.createElement('canvas')
  c.className='pdf-static-marks';c.width=Math.max(1,Math.round(d.width*k));c.height=Math.max(1,Math.round(d.height*k))
  const ctx=c.getContext('2d');ctx.setTransform(c.width/d.width,0,0,c.height/d.height,0,0);drawMarks(ctx,row.id)
  if(!c.isConnected)s.append(c);item.marks=c
 }
 function ensure(s,i){
  if(!s||slots[i]!==s)return Promise.resolve()
  const row=rows[i],d=dims.get(row.id),k=sizing(d),factor=Math.min(2,devicePixelRatio||1,3000/(Math.max(d.width,d.height)*k))
  const scale=k*factor,tag=scale.toFixed(5)
  let item=previews.get(s)
  if(item?.tag===tag)return item.promise
  if(!item){item={};previews.set(s,item)}
  item.task?.cancel();item.tag=tag;const token={};item.token=token
  // Keep the prior canvas on screen during resize/zoom; swap only a completed render.
  item.promise=(async()=>{
   try{
    const {p,rotation}=await view(row)
    if(previews.get(s)!==item||item.token!==token)return
    const v=p.getViewport({scale,rotation}),c=document.createElement('canvas');c.className='pdf-page-surface';c.setAttribute('aria-hidden','true')
    c.width=Math.max(1,Math.round(v.width));c.height=Math.max(1,Math.round(v.height))
    item.task=p.render({canvasContext:c.getContext('2d'),viewport:v});await item.task.promise
    if(previews.get(s)!==item||item.token!==token)return
    if(item.canvas)item.canvas.replaceWith(c);else s.prepend(c)
    item.canvas=c;item.task=null;s.dataset.ready='true';paintStatic(s,i)
   }catch(e){if(previews.get(s)===item&&item.token===token){item.task=null;item.tag=null;if(!item.canvas)delete s.dataset.ready}}
  })()
  return item.promise
 }
 function reconcile(){
  const b=root.getBoundingClientRect(),center=(b.top+b.bottom)/2
  const ranked=[...nearby].sort((a,b)=>{const ra=a.getBoundingClientRect(),rb=b.getBoundingClientRect();return Math.abs((ra.top+ra.bottom)/2-center)-Math.abs((rb.top+rb.bottom)/2-center)})
  if(slots[active])ranked.unshift(slots[active]);const keep=new Set([...new Set(ranked)].slice(0,10))
  for(const s of previews.keys())if(!keep.has(s))dispose(s)
  for(const s of keep)ensure(s,+s.dataset.slot)
 }
 function nearest(){
  const target=root.scrollTop+8
  let a=0,b=slots.length-1
  while(a<b){const m=(a+b)>>1;if(top(slots[m])+slots[m].offsetHeight<target)a=m+1;else b=m}
  if(root.scrollTop>0&&root.scrollTop+root.clientHeight>=root.scrollHeight-2)return slots.length-1
  const remaining=top(slots[a])+slots[a].offsetHeight-root.scrollTop
  // A short landscape page must not be skipped on a narrow phone viewport.
  return remaining<Math.min(root.clientHeight*.35,220,slots[a].offsetHeight*.35)&&a+1<slots.length?a+1:a
 }
 function track(){
  frame=0;if(!slots.length||locked()||root.scrollTop===lastTop)return
  lastTop=root.scrollTop;const i=nearest();if(i!==active)activate(i)
 }
 const schedule=()=>{if(!frame)frame=requestAnimationFrame(track)}
 root.addEventListener('scroll',schedule,{passive:true});root.addEventListener('focusout',schedule);root.addEventListener('pointerup',schedule)
 function sync(row,d,follow){
  const m=model()
  if(!m.on){if(slots.length)reset(true);return Promise.resolve()}
  const key=keyOf(m),changed=signature!==key||identity!==m.doc,index=m.rows.findIndex(r=>r.id===row.id)
  if(changed){
   if(!prepared?.ready||prepared.doc!==m.doc||prepared.key!==key)return Promise.resolve()
   reset(true);identity=m.doc;signature=key;rows=m.rows.slice();dims=new Map(prepared.dims)
   const f=document.createDocumentFragment();slots=rows.map((r,i)=>{const s=document.createElement('div');s.className='page-slot';s.dataset.slot=i;s.setAttribute('aria-label','Page '+(i+1));size(s,dims.get(r.id));f.append(s);return s});stack.append(f)
   observer=new IntersectionObserver(entries=>{for(const e of entries){const i=Number(e.target.dataset.slot);if(slots[i]!==e.target)continue;if(e.isIntersecting)nearby.add(e.target);else nearby.delete(e.target)}reconcile()},{root,rootMargin:'500px 0px'})
   for(const s of slots)observer.observe(s)
  }
  const prev=active,s=slots[index];if(!s)return Promise.resolve()
  const resized=oldWidth!==room()||oldZoom!==m.zoom,offset=(root.scrollTop-top(s))/Math.max(s.offsetHeight,1)
  if(resized){slots.forEach((s,i)=>size(s,dims.get(rows[i].id)));oldWidth=room();oldZoom=m.zoom;for(const s of previews.keys())ensure(s,+s.dataset.slot)}
  active=index
  // Marks for a former active page become a separate layer without touching its PDF.
  if(prev!==active&&prev>=0)paintStatic(slots[prev],prev)
  paintStatic(s,index)
  if(sheet.parentElement!==s)s.append(sheet)
  if(!follow&&(prev!==index||changed||manual))root.scrollTop=top(s)-6
  else if(!changed&&resized)root.scrollTop=top(s)+offset*s.offsetHeight
  manual=false;lastTop=root.scrollTop
  // Tiny previews are never allowed to cause unbounded canvas allocations.
  // Normal pages are pre-rendered before entering the viewport, plus the active destination.
  for(const [slot] of previews){const n=+slot.dataset.slot;if(Math.abs(n-index)>8){const r=slot.getBoundingClientRect(),b=root.getBoundingClientRect();if(r.bottom<b.top-500||r.top>b.bottom+500)dispose(slot)}}
  reconcile();const ready=ensure(s,index)
  return ready
 }
 stack.addEventListener('click',e=>{const s=e.target.closest('.page-slot');if(s&&s!==slots[active]&&!locked())activate(+s.dataset.slot)})
 return {prepare,sync,reset,jump(){manual=true},schedule}
}
