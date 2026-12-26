import {mountResultActions} from '../../shared/workflow-results.js'
import {registerWorkflowReceiver} from '../../shared/workflow.js'
import {zipSync} from 'fflate'
import {inspect,plan,split,LIMIT} from './core.js'
import {reset,enqueue,cancel} from '../merge-pdf-images/thumbs.js'
const $=id=>document.getElementById(id)
let src=null,docfile=null,serial=0,busy=false,urls=[],observer=null,lastClicked=null
const error=msg=>$('error').textContent=msg
function clearResult(){urls.forEach(URL.revokeObjectURL);urls=[];$('results').hidden=true;$('downloads').replaceChildren();$('zip').replaceChildren();$('status').textContent=''}
function link(name,bytes,mime){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([bytes],{type:mime}));urls.push(a.href);a.download=name;a.textContent='Download '+name;return a}
function lock(state){busy=state;for(const id of ['choose','change','mode','range','every','generate','sel-all','sel-odd','sel-even','sel-clear'])$(id).disabled=state;sync()}
function groups(){const mode=$('mode').value;return plan(mode,mode==='every'?$('every').value:$('range').value,src.getPageCount())}
function sync(){if(!src)return;const mode=$('mode').value,count=src.getPageCount();$('range-label').hidden=mode==='pages'||mode==='every';$('every-label').hidden=mode!=='every';$('every').max=String(count);$('gallery-actions').hidden=mode!=='extract';$('generate').textContent=mode==='extract'?'Create PDF':'Create PDFs';let sets=[],picked=new Set(),partOf=new Map()
 try{sets=groups();picked=new Set(sets.flat());sets.forEach((g,idx)=>g.forEach(p=>partOf.set(p,idx+1)))}catch{}
 for(const [i,tile] of [...$('gallery').children].entries()){tile.setAttribute('aria-pressed',String(picked.has(i)));tile.disabled=busy||mode!=='extract';const badge=tile.querySelector('.part-badge');if(badge){const part=partOf.get(i);badge.hidden=!(part&&(mode==='every'||mode==='ranges'));badge.textContent=part?'Part '+part:''}}
 $('picked-count').textContent=mode==='extract'?picked.size+' of '+count+' selected':sets.length?sets.length+(sets.length===1?' PDF':' PDFs'):''
 $('hint').textContent=mode==='ranges'?'Each comma-separated range becomes its own PDF.':'Enter ranges or click thumbnails (Shift+click for a range). Pages stay in document order.'}
function compact(list){const segments=[];for(const n of [...new Set(list)].sort((a,b)=>a-b)){const last=segments.at(-1);if(last&&last[1]===n-1)last[1]=n;else segments.push([n,n])}return segments.map(([a,b])=>a===b?String(a):a+'-'+b).join(', ')}
function thumbs(){observer?.disconnect();reset(new Set());$('gallery').replaceChildren();lastClicked=null;const e={id:'split-'+(++serial),kind:'pdf',file:docfile}
 observer=new IntersectionObserver(items=>{for(const entry of items){const img=entry.target,key=e.id+'-'+img.dataset.n;if(!entry.isIntersecting)cancel(key);else if(!img.hasAttribute('src'))enqueue({key,e,n:Number(img.dataset.n)},img)}},{root:$('gallery'),rootMargin:'180px'})
 for(let i=0;i<src.getPageCount();i++){const tile=document.createElement('button'),img=new Image(),badge=document.createElement('span');tile.type='button';tile.className='tile';img.alt='';img.dataset.n=i;badge.className='part-badge';badge.hidden=true;tile.append(img,'Page '+(i+1),badge);tile.onclick=ev=>{let selected=[];try{selected=groups().flat().map(x=>x+1)}catch{}const n=i+1;if(ev.shiftKey&&lastClicked!==null){const a=Math.min(lastClicked,n),b=Math.max(lastClicked,n);const range=[];for(let p=a;p<=b;p++)range.push(p);$('range').value=compact([...selected,...range])}else{$('range').value=compact(selected.includes(n)?selected.filter(x=>x!==n):[...selected,n])}lastClicked=n;edited()};$('gallery').append(tile);observer.observe(img)}}
async function openFile(f){if(!f||busy)return;lock(true);error('');$('status').textContent='Reading PDF…'
 try{if(f.size>LIMIT)throw Error('Choose a PDF smaller than 100 MB.');const next=await inspect(new Uint8Array(await f.arrayBuffer()));src=next;docfile=f;clearResult();$('filename').textContent=f.name;$('count').textContent=next.getPageCount()+' pages';$('mode').value='extract';$('range').value=next.getPageCount()===1?'1':'1-'+next.getPageCount();$('every').value=String(Math.min(2,next.getPageCount()));$('work').hidden=false;$('landing').hidden=true;thumbs()}catch(e){error(e.message)}finally{$('status').textContent='';lock(false)}}
function edited(){clearResult();error('');sync()}
$('mode').onchange=edited;$('range').oninput=edited;$('every').oninput=edited
function pickPages(fn){if(!src||busy)return;const pages=[];for(let i=1;i<=src.getPageCount();i++)if(fn(i))pages.push(i);$('range').value=compact(pages);lastClicked=null;edited()}
$('sel-all').onclick=()=>pickPages(()=>true)
$('sel-odd').onclick=()=>pickPages(p=>p%2===1)
$('sel-even').onclick=()=>pickPages(p=>p%2===0)
$('sel-clear').onclick=()=>pickPages(()=>false)
$('choose').onclick=$('change').onclick=()=>$('file').click();$('file').onchange=e=>{const f=e.target.files[0];e.target.value='';openFile(f)}
const zone=$('landing');zone.ondragover=e=>{e.preventDefault();zone.classList.add('over')};zone.ondragleave=()=>zone.classList.remove('over');zone.ondrop=e=>{e.preventDefault();zone.classList.remove('over');if(e.dataTransfer.files.length!==1)return error('Choose one PDF at a time.');openFile(e.dataTransfer.files[0])}
$('generate').onclick=async()=>{if(!src||busy)return;clearResult();error('');lock(true)
 try{const sets=groups(), base=(docfile.name.replace(/\.pdf$/i,'').replace(/[^\p{L}\p{N}_. -]/gu,'_').slice(0,75)||'document');$('status').textContent='Preparing pages…'
 const data=await split(src,sets,(i,n)=>$('status').textContent='Creating PDF '+i+' of '+n+'…'),zipEntries=Object.create(null)
 data.forEach((bytes,i)=>{const group=sets[i],suffix=$('mode').value==='extract'?'selected':group.length===1?'page-'+(group[0]+1):'pages-'+(group[0]+1)+'-'+(group.at(-1)+1);const name=base+'-'+suffix+'.pdf';zipEntries[name]=bytes;const li=document.createElement('li');li.append(link(name,bytes,'application/pdf'));const file=new File([bytes],name,{type:'application/pdf'});const workflow=document.createElement('span');li.append(workflow);mountResultActions(workflow,{source:'split-pdf',file:()=>file,status:s=>$('status').textContent=s});$('downloads').append(li)})
 if(data.length>1){const zipped=zipSync(zipEntries,{level:0});const a=link(base+'-split.zip',zipped,'application/zip');a.className='primary';a.textContent='Download all as ZIP';$('zip').append(a)}
 $('status').textContent=data.length+' '+(data.length===1?'PDF is':'PDFs are')+' ready.';$('results').hidden=false
 }catch(e){clearResult();error(e.message)}finally{lock(false)}}


registerWorkflowReceiver('split-pdf',()=>!src&&!busy,async file=>{await openFile(file);return docfile===file})
