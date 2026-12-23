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
   const byText=new Map(),bySource=new Map(),key=t=>t.replace(/ /g,'')
   for(const i of content.items){if(!i.str||!i.transform)continue;const list=byText.get(key(i.str))||[];list.push(i);byText.set(key(i.str),list)}
   for(const c of candidates){const list=bySource.get(key(c.text))||[];list.push(c);bySource.set(key(c.text),list)}
   for(const c of candidates){
    const same=i=>key(i.str)===key(c.text)&&Math.abs(i.transform[4]-c.x)<.05&&Math.abs(i.transform[5]-c.y)<.05
    const hits=(byText.get(key(c.text))||[]).filter(same)
    if(hits.length!==1||bySource.get(key(c.text)).filter(o=>Math.abs(o.x-c.x)<.05&&Math.abs(o.y-c.y)<.05).length!==1)continue
    const i=hits[0],t=i.transform
    if(i.dir!=='ltr'||Math.abs(t[1])>.001||Math.abs(t[2])>.001||t[0]<=0||t[3]<=0||!i.width)continue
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