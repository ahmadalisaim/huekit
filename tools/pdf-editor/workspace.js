import { TextLayer } from 'pdfjs-dist'

export function createWorkspace({pageState, jump, move, pageView, render}) {
 const $=id=>document.getElementById(id)
 const pagePanel=$('page-panel'),findPanel=$('find-panel'),thumbs=$('thumbs'),layer=$('find-layer'),query=$('find-query')
 let identity,orderKey='',signature='',observer,cache=new Map(),matches=[], active=-1, searchRun=0, layerRun=0, debounce,dragId
 const mobile=()=>matchMedia('(max-width:820px)').matches
 const visible=panel=>!panel.hidden
 const config=[[pagePanel,$('page-panel-toggle'),$('pages-dismiss')],[findPanel,$('find-toggle'),$('find-dismiss')]]
 function panel(target,open,restore=false){
  const [,button]=config.find(([p])=>p===target)
  if(open&&mobile())for(const [other] of config)if(other!==target)panel(other,false)
  target.hidden=!open;button.setAttribute('aria-expanded',String(open))
  if(target===pagePanel&&open)showPages()
  if(target===findPanel){
   if(open){query.focus();drawCurrent()}
   else{layerRun++;layer.replaceChildren()}
  }
  if(restore)button.focus({preventScroll:true})
  render()
 }
 for(const [target,button,dismiss] of config){
  button.onclick=()=>panel(target,target.hidden)
  dismiss.onclick=()=>panel(target,false,true)
 }
 document.addEventListener('keydown',e=>{
  if(e.defaultPrevented)return
  if(e.key==='Escape'){
   const open=config.find(([p])=>visible(p)&&p.contains(document.activeElement))??config.find(([p])=>visible(p))
   if(open){e.preventDefault();panel(open[0],false,true)}
  }
 })
 function showPages(){
  if(!visible(pagePanel))return
  const {rows,index}=pageState(),key=rows.map(row=>row.id+':'+row.angle).join('|')
  if(key!==signature){
   signature=key;observer?.disconnect();thumbs.replaceChildren()
   observer=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting){
     observer.unobserve(entry.target)
     const row=rows[Number(entry.target.dataset.index)]
     drawThumbnail(entry.target,row)
    }
   },{root:pagePanel,rootMargin:'70px'})
   rows.forEach((row,i)=>{
    const b=document.createElement('button');b.className='thumb';b.dataset.index=i;b.dataset.pageId=row.id;b.draggable=true
    const c=document.createElement('canvas');c.width=83;c.height=100;c.setAttribute('aria-hidden','true')
    b.append(c,document.createTextNode('Page '+(i+1)))
    b.onclick=()=>{jump(row.id);if(mobile())panel(pagePanel,false,true)}
    b.onkeydown=async e=>{
     if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();const delta=e.key==='ArrowDown'?1:-1
      if(e.altKey){await move(row.id,i+delta);thumbs.querySelectorAll('button')[i+delta]?.focus()}
      else (e.key==='ArrowDown'?b.nextElementSibling:b.previousElementSibling)?.focus()
     }
    }
    b.ondragstart=e=>{dragId=row.id;e.dataTransfer.setData('text/plain','HueKit page');e.dataTransfer.effectAllowed='move'}
    b.ondragover=e=>{if(dragId!=null)e.preventDefault()}
    b.ondrop=e=>{if(dragId!=null){e.preventDefault();move(dragId,i);dragId=null}}
    b.ondragend=()=>{dragId=null}
    thumbs.append(b);observer.observe(b)
   })
  }
  for(const [i,b] of [...thumbs.children].entries())b.setAttribute('aria-current',String(i===index))
 }
 async function drawThumbnail(button,row){
  const id=identity
  try{
   const {p,rotation}=await pageView(row)
   if(!button.isConnected||id!==identity)return
   const raw=p.getViewport({scale:1,rotation}),v=p.getViewport({scale:Math.min(103/raw.width,103/raw.height),rotation})
   const c=button.firstElementChild;c.width=Math.ceil(v.width);c.height=Math.ceil(v.height)
   await p.render({canvasContext:c.getContext('2d'),viewport:v}).promise
  }catch{ /* Keep the accessible page number when a preview cannot render. */ }
 }
 function lookup(row){
  if(!cache.has(row.id))cache.set(row.id,pageView(row).then(({p})=>p.getTextContent()).catch(()=>null))
  return cache.get(row.id)
 }
 function findInPage(text,matcher,row){
  let full='';const slots=[]
  if(!text)return []
  for(const item of text.items){
   if(!('str' in item))continue
   const start=full.length;full+=item.str;slots.push({start,end:full.length});if(item.hasEOL)full+=' '
  }
  return [...full.matchAll(matcher)].map(match=>{
   const begin=match.index,end=begin+match[0].length
   const ranges=slots.flatMap((s,run)=>s.end<=begin||s.start>=end?[]:[{run,start:Math.max(begin,s.start)-s.start,end:Math.min(end,s.end)-s.start}])
   return {id:row.id,ranges,snippet:full.slice(Math.max(0,begin-32),Math.min(full.length,end+32))}
  })
 }
 async function search(){
  const term=query.value.trim(),run=++searchRun,{rows}=pageState()
  matches=[];active=-1;renderMatches(term?'Searching…':'');layerRun++;layer.replaceChildren()
  if(!term||!identity)return
  const matcher=new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'giu')
  let skipped=0
  for(const row of rows){
   const text=await lookup(row)
   if(run!==searchRun)return
   if(!text)skipped++
   for(const hit of findInPage(text,matcher,row))matches.push(hit)
  }
  if(run!==searchRun)return
  renderMatches(matches.length?'':skipped===rows.length?'Search unavailable':'No matches')
  if(matches.length)select(0,false)
 }
 function renderMatches(message){
  const out=$('find-results');out.replaceChildren()
  const {rows}=pageState()
  $('find-count').textContent=message||(matches.length?((active+1)+' of '+matches.length+' matches'):'')
  $('find-prev').disabled=$('find-next').disabled=!matches.length
  matches.slice(0,300).forEach((m,i)=>{
   const page=rows.findIndex(row=>row.id===m.id)+1;if(!page)return
   const b=document.createElement('button');b.className='find-result';b.setAttribute('aria-current',String(active===i))
   const s=document.createElement('small');s.textContent='Page '+page;b.append(s,document.createTextNode(m.snippet))
   b.onclick=()=>select(i,true);out.append(b)
  })
 }
 function select(i,scroll){
  if(!matches.length)return
  active=(i+matches.length)%matches.length
  $('find-count').textContent=(active+1)+' of '+matches.length+' matches'
  ;[...$('find-results').children].forEach((b,j)=>b.setAttribute('aria-current',String(j===active)))
  const target=matches[active]
  if(scroll){if(mobile())panel(findPanel,false,true);jump(target.id,true)}
  else drawCurrent()
 }
 query.addEventListener('input',()=>{clearTimeout(debounce);searchRun++;debounce=setTimeout(search,170)})
 query.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();if(matches.length)select(active+(e.shiftKey?-1:1),true);else{clearTimeout(debounce);search()}}})
 $('find-prev').onclick=()=>select(active-1,true);$('find-next').onclick=()=>select(active+1,true)
 async function drawCurrent(scrolling=false){
  const run=++layerRun
  layer.replaceChildren();delete layer.dataset.scale;delete layer.dataset.pageId
  const {rows,index,scale}=pageState(),row=rows[index]
  if(!row||!scale||!matches.some(m=>m.id===row.id))return
  if(!visible(findPanel)&&!scrolling)return
  try{
   const [{p,rotation},content]=await Promise.all([pageView(row),lookup(row)])
   if(run!==layerRun||!content)return
   const target=document.createElement('div');target.className='pdf-search-source'
   const viewport=p.getViewport({scale,rotation});target.style.setProperty('--total-scale-factor',String(scale*(viewport.userUnit||1)))
   layer.append(target)
   const tl=new TextLayer({textContentSource:content,container:target,viewport})
   await tl.render()
   if(run!==layerRun)return
   const root=layer.getBoundingClientRect()
   matches.forEach((m,i)=>{
    if(m.id!==row.id)return
    for(const part of m.ranges){
     const n=tl.textDivs[part.run]?.firstChild
     if(n?.nodeType!==Node.TEXT_NODE||n.length<part.end)continue
     const range=document.createRange();range.setStart(n,part.start);range.setEnd(n,part.end)
     for(const r of range.getClientRects()){
      const x=Math.max(0,r.left-root.left),y=Math.max(0,r.top-root.top),w=Math.min(root.width,r.right-root.left)-x,h=Math.min(root.height,r.bottom-root.top)-y
      if(w<1||h<1)continue
      const mark=document.createElement('span');mark.className='find-hit'+(i===active?' active':'')
      Object.assign(mark.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});layer.append(mark)
     }
    }
   })
   target.remove();layer.dataset.scale=String(scale);layer.dataset.pageId=String(row.id)
   if(scrolling)layer.querySelector('.find-hit.active')?.scrollIntoView({block:'nearest',inline:'nearest'})
  }catch{if(run===layerRun)layer.replaceChildren()}
 }
 function sync(scrolling=false){
  const {document:next,rows}=pageState()
  if(identity!==next){
   identity=next;cache.clear();searchRun++;layerRun++;matches=[];active=-1;signature='';query.value='';layer.replaceChildren();renderMatches('')
   for(const [p,b] of config){p.hidden=true;b.setAttribute('aria-expanded','false')}
  }
  const old=matches.length
  const ids=new Map(rows.map((row,i)=>[row.id,i]))
  const item=matches[active]
  matches=matches.filter(m=>ids.has(m.id)).sort((a,b)=>ids.get(a.id)-ids.get(b.id))
  if(item)active=matches.indexOf(item)
  const nextOrder=rows.map(row=>row.id).join('|');if(old!==matches.length&&query.value.trim())search();else if(orderKey!==nextOrder&&matches.length)renderMatches('')
  orderKey=nextOrder
  showPages()
  drawCurrent(scrolling)
 }
 return {sync}
}
