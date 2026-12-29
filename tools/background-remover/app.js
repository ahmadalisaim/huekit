import {registerWorkflowReceiver} from '../../shared/workflow.js'
import { mountResultActions } from '../../shared/workflow-results.js'
import {bindDropzone} from '../../shared/dropzone.js'

const $=id=>document.getElementById(id), dim=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h})
const COPY_SVG='<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'
const CHECK_SVG='<path d="M20 6 9 17l-5-5"/>'

let image=null,mask=null,origMask=null,warmWorker=null,running=false,jobId=0,version=0,fileName='',showing='original',saving=false,output=null,outputToken=0
let dragging=false,brushMode='off',brushing=false,lastBrushPoint=null,maskDirty=false,maskGen=0,copyTimer=null
let cachedCutout=null,cachedCutoutKey=''

const resultHost=document.createElement('div');$('save').parentElement.after(resultHost)
const resultActions=mountResultActions(resultHost,{source:'background-remover',file:()=>running||saving?null:output,status:message,layout:'shelf'})
const base=new URL('../../background-remover/',document.location.href).href

function activeBg(){const v=$('bg').value;return v==='custom'?$('bg-color').value:v}

function invalidateCutoutCache(){
  if(cachedCutout){cachedCutout.width=cachedCutout.height=1;cachedCutout=null}
  cachedCutoutKey=''
}

function getCompareCutout(){
  const key=version+'|'+maskGen+'|'+activeBg()
  if(cachedCutout&&cachedCutoutKey===key)return cachedCutout
  invalidateCutoutCache()
  cachedCutout=composeCutout(false)
  cachedCutoutKey=key
  return cachedCutout
}

function trimBounds(m,imgW,imgH){
  const g=m.getContext('2d'),{data,width:mw,height:mh}=g.getImageData(0,0,m.width,m.height)
  let minX=mw,minY=mh,maxX=-1,maxY=-1
  for(let y=0;y<mh;y++)for(let x=0;x<mw;x++){if(data[(y*mw+x)*4+3]>16){if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y}}
  if(maxX<minX||maxY<minY)return {x:0,y:0,w:imgW,h:imgH}
  const pad=2,sx=imgW/mw,sy=imgH/mh
  const x=Math.max(0,Math.floor(minX*sx)-pad),y=Math.max(0,Math.floor(minY*sy)-pad)
  const r=Math.min(imgW,Math.ceil((maxX+1)*sx)+pad),b=Math.min(imgH,Math.ceil((maxY+1)*sy)+pad)
  return {x,y,w:Math.max(1,r-x),h:Math.max(1,b-y)}
}

function composeCutout(allowTrim){
  const full=dim(image.width,image.height),g=full.getContext('2d')
  g.drawImage(image,0,0);g.globalCompositeOperation='destination-in';g.drawImage(mask,0,0,full.width,full.height)
  const bg=activeBg()
  if(bg){g.globalCompositeOperation='destination-over';g.fillStyle=bg;g.fillRect(0,0,full.width,full.height)}
  if(!allowTrim||!$('trim').checked)return full
  const box=trimBounds(mask,image.width,image.height)
  if(box.x===0&&box.y===0&&box.w===image.width&&box.h===image.height)return full
  const out=dim(box.w,box.h);out.getContext('2d').drawImage(full,box.x,box.y,box.w,box.h,0,0,box.w,box.h)
  full.width=full.height=1;return out
}

function invalidateOutput(){outputToken++;output=null;resultActions.refresh()}
function prepareOutput(){
  invalidateOutput();invalidateCutoutCache()
  if(!image||!mask||running)return
  const t=outputToken,c=composeCutout(true),w=c.width,h=c.height
  c.toBlob(blob=>{
    c.width=c.height=1
    if(t!==outputToken)return
    output=blob?new File([blob],fileName+'-cutout.png',{type:'image/png'}):null
    if($('trim').checked&&output&&w*h<image.width*image.height)message('Cutout ready · Trimmed to '+w+' × '+h+' px.')
    refresh()
  },'image/png')
}

function killWorker(){warmWorker?.terminate();warmWorker=null;running=false}
function message(s){$('status').textContent=s}

function drawCompareSplit(){
  if(!image||!mask)return
  const p=$('preview'),g=p.getContext('2d')
  if(p.width!==image.width)p.width=image.width
  if(p.height!==image.height)p.height=image.height
  const pct=Number($('compare-slider').value),splitX=Math.round(p.width*(pct/100))
  $('compare-pct').textContent=pct+'%'
  const cut=getCompareCutout()
  g.clearRect(0,0,p.width,p.height)
  g.save();g.beginPath();g.rect(0,0,splitX,p.height);g.clip();g.drawImage(image,0,0);g.restore()
  g.save();g.beginPath();g.rect(splitX,0,p.width-splitX,p.height);g.clip();g.drawImage(cut,0,0);g.restore()
  const lw=Math.max(2,Math.round(p.width/240)),r=Math.max(10,Math.round(p.width/42))
  g.save()
  g.strokeStyle='rgba(0,0,0,.45)';g.lineWidth=lw+2;g.beginPath();g.moveTo(splitX,0);g.lineTo(splitX,p.height);g.stroke()
  g.strokeStyle='#ffffff';g.lineWidth=lw;g.beginPath();g.moveTo(splitX,0);g.lineTo(splitX,p.height);g.stroke()
  g.fillStyle='#ffffff';g.strokeStyle='rgba(0,0,0,.45)';g.lineWidth=Math.max(1.5,lw*.75)
  g.beginPath();g.arc(splitX,p.height/2,r,0,Math.PI*2);g.fill();g.stroke()
  g.restore()
}

function refresh(){
  const busy=running||saving
  $('work').hidden=!image;$('run').disabled=busy;$('cancel').hidden=!running
  $('save').hidden=!mask;$('save').disabled=busy||!output
  $('copy-png').hidden=!mask;$('copy-png').disabled=busy||!output
  resultActions.refresh()
  $('cutout').disabled=!mask;$('compare').disabled=!mask
  $('bgwrap').hidden=!mask||showing==='original'
  $('bg-color').hidden=$('bg').value!=='custom'
  $('compare-wrap').hidden=!mask||showing!=='compare'
  $('refine-bar').hidden=!mask||showing!=='cutout'
  $('brush-size-wrap').hidden=brushMode==='off'
  $('brush-reset').hidden=!maskDirty
  for(const m of ['off','erase','restore'])$('brush-'+m).setAttribute('aria-pressed',String(brushMode===m))
  $('stage').classList.toggle('comparing',Boolean(mask)&&showing==='compare')
  $('stage').classList.toggle('brushing',Boolean(mask)&&showing==='cutout'&&brushMode!=='off')
  for(const name of ['original','cutout','compare'])$(name).setAttribute('aria-pressed',String(name===showing))
  if(!image)return
  if(showing==='compare'&&mask){drawCompareSplit();return}
  const p=$('preview'),g=p.getContext('2d')
  if(showing==='cutout'&&mask){
    const cut=composeCutout(brushMode==='off')
    if(p.width!==cut.width)p.width=cut.width;if(p.height!==cut.height)p.height=cut.height
    g.clearRect(0,0,p.width,p.height);g.drawImage(cut,0,0);cut.width=cut.height=1;return
  }
  if(p.width!==image.width)p.width=image.width;if(p.height!==image.height)p.height=image.height
  g.clearRect(0,0,p.width,p.height);g.drawImage(image,0,0)
}

function paintMask(e){
  if(!mask||!image||showing!=='cutout'||brushMode==='off')return
  const p=$('preview'),r=p.getBoundingClientRect()
  if(!r.width||!r.height)return
  const nx=(e.clientX-r.left)/r.width,ny=(e.clientY-r.top)/r.height
  // While refining, always show the complete untrimmed image. Coordinates
  // therefore remain stable even as the foreground margins change.
  const mx=nx*mask.width,my=ny*mask.height
  const radius=Number($('brush-size').value)
  const mg=mask.getContext('2d')
  mg.save()
  mg.globalCompositeOperation=brushMode==='erase'?'destination-out':'source-over'
  mg.fillStyle='rgba(0,0,0,1)'
  mg.strokeStyle=mg.fillStyle
  mg.lineWidth=2*radius;mg.lineCap='round'
  if(lastBrushPoint){mg.beginPath();mg.moveTo(...lastBrushPoint);mg.lineTo(mx,my);mg.stroke()}
  mg.beginPath();mg.arc(mx,my,radius,0,Math.PI*2);mg.fill()
  mg.restore()
  lastBrushPoint=[mx,my]
  maskDirty=true;maskGen++;invalidateCutoutCache()
  const cut=composeCutout(false)
  if(p.width!==cut.width)p.width=cut.width;if(p.height!==cut.height)p.height=cut.height
  const g=p.getContext('2d');g.clearRect(0,0,p.width,p.height);g.drawImage(cut,0,0);cut.width=cut.height=1
  $('brush-reset').hidden=false
}

function sizes(bytes){const d=new DataView(bytes),u=new Uint8Array(bytes),tag=i=>String.fromCharCode(...u.slice(i,i+4));if(d.getUint32(0)===0x89504e47&&tag(12)==='IHDR')return[d.getUint32(16),d.getUint32(20)];if(tag(0)==='RIFF'&&tag(8)==='WEBP'){if(tag(12)==='VP8X'){const n=i=>u[i]+256*u[i+1]+65536*u[i+2];return[n(24)+1,n(27)+1]}if(tag(12)==='VP8 ')return[d.getUint16(26,true)&16383,d.getUint16(28,true)&16383];if(tag(12)==='VP8L'){const n=d.getUint32(21,true);return[(n&16383)+1,((n>>>14)&16383)+1]}}if(d.getUint16(0)===0xffd8){for(let i=2;i+8<u.length;){if(u[i++]!==255)break;while(u[i]===255)i++;const m=u[i++];if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(m))return[d.getUint16(i+5),d.getUint16(i+3)];const len=d.getUint16(i);if(len<2)break;i+=len}}throw Error('Choose a valid JPG, PNG or WebP image.')}

$('choose').onclick=()=>$('file').click()
$('file').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return
  const v=++version
  if(running)killWorker()
  saving=false;image=null;mask=null;origMask=null;maskDirty=false;brushMode='off';invalidateCutoutCache();invalidateOutput();showing='original';$('bg').value='';$('trim').checked=false;$('compare-slider').value='50';refresh();message('Opening image…')
  let url
  try{
    if(f.size>25*1024*1024)throw Error('Choose an image smaller than 25 MB.')
    let size;try{size=sizes(await f.arrayBuffer())}catch{throw Error('Choose a valid JPG, PNG or WebP image.')}
    if(!size[0]||!size[1]||size[0]*size[1]>24000000||Math.max(...size)>32767)throw Error('This image is too large. Use an image under 24 megapixels and 32,768 pixels per edge.')
    const el=new Image();url=URL.createObjectURL(f);el.src=url;await el.decode()
    if(v!==version)return
    const s=Math.min(1,3072/Math.max(el.naturalWidth,el.naturalHeight)),c=dim(Math.max(1,Math.round(el.naturalWidth*s)),Math.max(1,Math.round(el.naturalHeight*s)))
    c.getContext('2d').drawImage(el,0,0,c.width,c.height);image=c;fileName=f.name.replace(/\.[^.]*$/,'')
    $('fileinfo').textContent=f.name+' · '+c.width+' × '+c.height+' px output';message('Ready to remove the background.')
  }catch(err){if(v===version){$('fileinfo').textContent='No image selected.';message(err.message)}}
  finally{if(url)URL.revokeObjectURL(url);if(v===version)refresh()}
}

$('run').onclick=()=>{
  if(!image||running)return
  const c=dim(320,320),g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,320,320);g.drawImage(image,0,0,320,320)
  const rgba=g.getImageData(0,0,320,320).data
  const myJob=++jobId
  const failed=s=>{killWorker();message(s);refresh()}
  try{
    if(!warmWorker)warmWorker=new Worker(base+'worker.js',{type:'module'})
    running=true;refresh();message('Starting…')
    warmWorker.onerror=()=>failed('The local cutout engine could not start. Try again in a current browser.')
    warmWorker.onmessage=({data})=>{
      if(!running||data.jobId!==myJob)return
      if(data.error){running=false;message('Could not remove the background. '+data.error);refresh();return}
      if(data.message){message(data.message);return}
      const m=dim(320,320),mg=m.getContext('2d'),a=mg.createImageData(320,320)
      for(let i=0;i<data.mask.length;i++)a.data[i*4+3]=data.mask[i]
      mg.putImageData(a,0,0)
      const orig=dim(320,320);orig.getContext('2d').drawImage(m,0,0)
      mask=m;origMask=orig;maskDirty=false;maskGen++;showing='cutout';running=false
      prepareOutput();refresh();message('Cutout ready. Check the edges or use Refine mask before downloading.')
    }
    warmWorker.postMessage({base,rgba,jobId:myJob},[rgba.buffer])
  }catch{failed('This browser could not start the local cutout engine.')}
}

$('cancel').onclick=()=>{killWorker();refresh();message('Canceled. Your original image is unchanged.')}
for(const id of ['original','cutout','compare'])$(id).onclick=()=>{showing=id;if(id!=='cutout')brushMode='off';refresh()}
for(const m of ['off','erase','restore'])$('brush-'+m).onclick=()=>{brushMode=m;refresh()}
$('brush-reset').onclick=()=>{if(!origMask)return;mask=dim(320,320);mask.getContext('2d').drawImage(origMask,0,0);maskDirty=false;maskGen++;prepareOutput();refresh();message('Mask reset to AI cutout.')}
$('bg').onchange=()=>{invalidateCutoutCache();prepareOutput();refresh()}
$('bg-color').oninput=()=>{invalidateCutoutCache();prepareOutput();refresh()}
$('trim').onchange=()=>{prepareOutput();refresh()}
$('compare-slider').oninput=()=>{drawCompareSplit()}

function setSplitFromPointer(e){const r=$('preview').getBoundingClientRect();if(!r.width)return;const pct=Math.max(0,Math.min(100,Math.round(((e.clientX-r.left)/r.width)*100)));$('compare-slider').value=String(pct);drawCompareSplit()}
$('preview').addEventListener('pointerdown',e=>{
  if(showing==='compare'&&mask){dragging=true;$('preview').setPointerCapture(e.pointerId);setSplitFromPointer(e);return}
  if(showing==='cutout'&&mask&&brushMode!=='off'){brushing=true;lastBrushPoint=null;invalidateOutput();refresh();$('preview').setPointerCapture(e.pointerId);paintMask(e)}
})
$('preview').addEventListener('pointermove',e=>{
  if(dragging){setSplitFromPointer(e);return}
  if(brushing)paintMask(e)
})
const endPointer=()=>{dragging=false;if(brushing){brushing=false;lastBrushPoint=null;prepareOutput();refresh()}}
$('preview').addEventListener('pointerup',endPointer)
$('preview').addEventListener('pointercancel',endPointer)

$('save').onclick=()=>{if(!output||saving||running)return;showing='cutout';refresh();const url=URL.createObjectURL(output),a=document.createElement('a');a.href=url;a.download=output.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);message('PNG ready. The original image was not changed.')}
$('copy-png').onclick=async()=>{
  if(!output||saving||running)return
  if(!navigator.clipboard?.write||typeof ClipboardItem==='undefined'){message('Copying images is not supported in this browser. Use Download PNG instead.');return}
  try{
    await navigator.clipboard.write([new ClipboardItem({'image/png':output})])
    message('PNG copied to clipboard.')
    clearTimeout(copyTimer)
    $('copy-png').querySelector('.copy-ico').innerHTML=CHECK_SVG
    $('copy-png').querySelector('span').textContent='Copied!'
    copyTimer=setTimeout(()=>{$('copy-png').querySelector('.copy-ico').innerHTML=COPY_SVG;$('copy-png').querySelector('span').textContent='Copy PNG'},1800)
  }catch{message('Could not copy PNG to clipboard. Use Download PNG instead.')}
}

bindDropzone($('drop'),files=>{if(files.length>1){message('Choose one image at a time.');return}if(files[0])void $('file').onchange({target:{files:[files[0]],value:''}})},{disabled:()=>running||saving})
window.addEventListener('pagehide',()=>{killWorker();invalidateCutoutCache();invalidateOutput()})
registerWorkflowReceiver('background-remover',()=>!image&&!running&&!saving,async file=>{await $('file').onchange({target:{files:[file],value:''}});return !!image})
