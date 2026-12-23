let observer=null, module, version=0, dragKey=null, touch=null
const ensure=()=>module||=(import('./thumbs.js'))
export function renderPageView({order,visible,busy,onMove,onInsert}){
 const host=document.getElementById('pages-list'), token=++version, byKey=new Map(order.map(p=>[p.key,p]))
 if(observer)observer.disconnect();observer=null;dragKey=null;touch=null
 document.body.classList.toggle('gallery-open',visible);host.replaceChildren();if(module)module.then(m=>{if(token===version)m.reset(new Set(order.map(x=>x.key)))})
 if(!visible)return
 observer=new IntersectionObserver(events=>{for(const e of events){const key=e.target.dataset.key,item=byKey.get(key);if(!item)continue
   ensure().then(m=>{if(token!==version)return;if(e.isIntersecting)m.enqueue(item,e.target.querySelector('img'));else m.cancel(key)})
 }},{rootMargin:'220px'})
 function button(text,label,click){const b=document.createElement('button');b.type='button';b.textContent=text;b.title=label;b.setAttribute('aria-label',label);b.disabled=busy;b.onclick=click;return b}
 const gap=(cell,i)=>{const b=button('+',i===0?'Insert files before page 1':'Insert files after page '+i,()=>onInsert(i));b.className='page-gap'+(i===order.length?' gap-end':'');b.dataset.index=i;cell.append(b)}
 const locate=k=>order.findIndex(p=>p.key===k)
 function finish(key,to,focus){if(!key||to<0||locate(key)===to)return;onMove(key,to);if(focus)host.querySelector('[data-key="'+key+'"] .handle')?.focus()}
 for(const [i,p] of order.entries()){
  const cell=document.createElement('div');cell.className='page-cell';gap(cell,i);const row=document.createElement('article');row.dataset.key=p.key;row.className='page-item'
  const img=new Image();img.alt='Thumbnail of '+p.e.file.name+', page '+(p.n+1);img.draggable=false;const paper=document.createElement('div');paper.className='page-paper';paper.append(img)
  const heading=document.createElement('strong');heading.textContent='Page '+(i+1)
  const cap=document.createElement('small');cap.textContent=p.e.file.name+' · '+(p.e.kind==='pdf'?'source page '+(p.n+1):'image');cap.title=cap.textContent
  const details=document.createElement('div');details.className='page-info';details.append(heading,cap)
  const actions=document.createElement('div');actions.className='page-actions'
  const h=button('⠿','Drag page '+(i+1)+' or use arrow keys to move',()=>{});h.className='handle';h.draggable=!busy
  h.onkeydown=e=>{if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();finish(p.key,Math.min(order.length-1,Math.max(0,i+(['ArrowUp','ArrowLeft'].includes(e.key)?-1:1))),true)}}
  const up=button('↑','Move page '+(i+1)+' earlier',()=>finish(p.key,i-1,true)),down=button('↓','Move page '+(i+1)+' later',()=>finish(p.key,i+1,true));up.disabled||=i===0;down.disabled||=i===order.length-1
  h.textContent='\u283f';up.textContent='\u2190';down.textContent='\u2192';actions.append(up,down);row.append(paper,details,h,actions);cell.append(row);if(i+1===order.length)gap(cell,i+1);host.append(cell);observer.observe(row)
  row.draggable=!busy
  row.ondragstart=e=>{if(busy)return;dragKey=p.key;e.dataTransfer.setData('text/plain',p.key);e.dataTransfer.effectAllowed='move'}
  row.ondragover=e=>{if(dragKey){e.preventDefault();row.classList.add('target')}}
  row.ondragleave=()=>row.classList.remove('target')
  row.ondrop=e=>{if(dragKey){e.preventDefault();row.classList.remove('target');finish(dragKey,i,false);dragKey=null}}
  row.ondragend=()=>{dragKey=null;host.querySelectorAll('.target').forEach(n=>n.classList.remove('target'))}
  h.onpointerdown=e=>{if(e.pointerType==='mouse'||busy)return;e.preventDefault();h.setPointerCapture(e.pointerId);touch={id:e.pointerId,key:p.key,target:i};row.classList.add('moving')}
  h.onpointermove=e=>{if(!touch||touch.id!==e.pointerId)return;const d=38;if(e.clientY<d)window.scrollBy(0,-18);else if(e.clientY>innerHeight-d)window.scrollBy(0,18)
    const dest=document.elementFromPoint(e.clientX,e.clientY)?.closest('.page-item')
    if(dest&&host.contains(dest)){touch.target=locate(dest.dataset.key);host.querySelectorAll('.target').forEach(n=>n.classList.remove('target'));dest.classList.add('target')}}
  const end=(e,apply)=>{if(!touch||e.pointerId!==touch.id)return;const t=touch;touch=null;host.querySelectorAll('.moving,.target').forEach(n=>n.classList.remove('moving','target'));if(apply)finish(t.key,t.target,false)}
  h.onpointerup=e=>end(e,true);h.onpointercancel=e=>end(e,false)
 }
}
