import { analyzeNative, replaceNative } from './native-text.js'

// Only expose source strings if an independently extracted, visible PDF.js item
// agrees with both the decoded text and its original page-space baseline.
export function nativeEditor({state, apply, status}) {
 const layer=document.getElementById('native-layer')
 let token=0,cached,field,fieldSource,active=false
 function clear(){++token;field=null;layer.replaceChildren()}
 function setMode(on){active=on;clear();if(on)refresh()}
 async function refresh(){
  if(!active)return
  const s=state()
  // Mobile keyboards resize the visual viewport. Keep typed, uncommitted text.
  if(field&&fieldSource?.bytes===s.bytes&&fieldSource?.index===s.index)return
  clear();const run=token,{bytes,index,page,viewport,scale}=s
  if(!index||!page||!viewport||viewport.rotation!==0){status('Editing original text is unavailable on blank or rotated pages.');return}
  try{
   if(cached?.bytes!==bytes||cached.index!==index)cached={bytes,index,items:analyzeNative(bytes,index)}
   const [candidates,content]=await Promise.all([cached.items,page.getTextContent({disableNormalization:true})])
   if(run!==token||state().bytes!==bytes||!active)return
   const key=t=>t.replace(/ /g,''),choices=[],claims=new Map()
   for(const i of content.items){
    const t=i.transform;if(!i.str?.trim()||!t||i.dir!=='ltr'||Math.abs(t[1])>.001||Math.abs(t[2])>.001||t[0]<=0||t[3]<=0||!i.width)continue
    const x=t[4],y=t[5],exact=candidates.filter(c=>key(c.text)===key(i.str)&&Math.abs(c.x-x)<.05&&Math.abs(c.y-y)<.05)
    let runs=exact.length===1?exact:null
    if(!runs&&exact.length===0){
     const group=candidates.filter(c=>Math.abs(c.y-y)<.05&&c.x>=x-.05&&c.x+c.width<=x+i.width+Math.max(1,i.height*.25)).sort((a,b)=>a.x-b.x)
     if(group.length>1&&group.length<=32&&Math.abs(group[0].x-x)<.05&&key(group.map(c=>c.text).join(''))===key(i.str)&&group.slice(1).every((c,j)=>group[j].next===c.id))runs=group
    }
    if(!runs)continue
    choices.push({i,runs});for(const c of runs)claims.set(c.id,(claims.get(c.id)||0)+1)
   }
   for(const {i,runs} of choices){
    if(runs.some(r=>claims.get(r.id)!==1))continue
    const c={...runs[0],id:runs.map(r=>r.id).join('+'),text:i.str},t=i.transform
    const [x,bottom]=viewport.convertToViewportPoint(c.x,c.y)
    const h=t[3]*viewport.userUnit,asc=content.styles[i.fontName]?.ascent??.82
    const b=document.createElement('button');b.type='button';b.className='native-hit';b.setAttribute('aria-label','Edit: '+c.text);b.title='Edit: '+c.text
    Object.assign(b.style,{left:x*scale+'px',top:(bottom-h*asc)*scale+'px',width:i.width*viewport.userUnit*scale+'px',height:h*scale+'px'})
    b.onclick=()=>begin(c,b,s);layer.append(b)
   }
   status(layer.childElementCount?'Click outlined original text to change it. Enter saves; Escape cancels. Longer text must fit the original space.':'No safely editable original text on this page. Scans, outlined letters and some fonts are not supported. Use Text to add new text.')
  }catch{if(run===token)status('Original text editing is unavailable for this PDF. You can still add text separately.')}
 }
 function begin(c,b,s){
  if(field||state().busy)return
  const i=document.createElement('input');i.id='native-input';i.value=c.text;i.maxLength=300;i.setAttribute('aria-label','Edit original PDF text');i.setAttribute('autocomplete','off')
  const box=b.getBoundingClientRect();Object.assign(i.style,{left:b.style.left,top:b.style.top,width:'min(100%, '+Math.max(box.width+18,100)+'px)',maxWidth:'calc(100% - '+b.style.left+')',fontSize:Math.max(16,box.height)+'px'})
  field=i;fieldSource=s;layer.append(i);i.focus({preventScroll:true});i.select()
  let saving=false
  async function finish(cancel=false){
   if(saving||field!==i)return
   if(cancel||i.value===c.text){field=null;i.remove();return}
   saving=true;i.readOnly=true
   try{
    await apply(s.bytes,()=>replaceNative(s.bytes,s.index,c.id,i.value))
    if(field===i){field=null;i.remove()}
   }catch(e){if(i.isConnected){status(e.message||'This change could not be applied. Your file was not changed.');i.readOnly=false;i.focus({preventScroll:true})}}
   finally{saving=false}
  }
  i.onkeydown=e=>{if(e.key==='Escape'||e.key==='Enter'){e.preventDefault();e.stopPropagation();finish(e.key==='Escape')}}
  i.onblur=()=>finish()
 }
 return {setMode,refresh, clear, reset(){cached=null;setMode(false)}, get editing(){return !!field}}
}