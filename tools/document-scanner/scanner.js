import {openScanIn,scanTargets,registerWorkflowReceiver} from '../../shared/workflow.js'
import {review} from './review.js'
import {cameraFeedback} from './live-frame.js'
import {findPaper} from './edges.js'
import {PDFDocument} from 'pdf-lib'
import {canvas,scaled,turn,fullPage,validQuad,project,pagePixels,jpeg} from './imaging.js'
const $=id=>document.getElementById(id),pages=[];let selected=-1,original=null,rotated=null,preview=false,busy=false,stream=null,token=0,serial=0,retakeId=null,autoEdges=true,endFeedback=null
const say=s=>{$('status').textContent=s},current=()=>pages[selected],maxPages=24,maxBytes=80*1024*1024
const presets=Object.freeze({high:{limit:3000,jpeg:.94},medium:{limit:2200,jpeg:.80},low:{limit:1400,jpeg:.55}})
const controls=['camera','pick','pick-more','next-scan','finish','retake','edges','mode','rotate','reset','filter','earlier','later','remove','paper','quality','ocr-enable','save','capture']
const showReview=review({$,pages,selected:()=>selected,current,run,select,draw,edit:()=>{preview=false;draw()},restore:s=>{Object.assign(current(),{rot:s.rot,q:s.q,filter:s.filter,edgeNote:s.edgeNote});rotated=turn(original,s.rot)},busy:()=>busy});
function controlsUpdate(){document.body.dataset.desktopBusy=String(busy);for(const id of controls)$(id).disabled=busy;for(const b of document.querySelectorAll('[data-workflow]'))b.disabled=busy||!pages.length; $('next-scan').disabled=busy||pages.length>=maxPages;$('capture').disabled=busy||!stream||!$('video').videoWidth;$('earlier').disabled=busy||selected<1;$('later').disabled=busy||selected===pages.length-1}
async function run(fn){if(busy)return;busy=true;controlsUpdate();try{await fn()}catch(e){say(e.message||'Something went wrong. Please try again.')}finally{busy=false;controlsUpdate();queueEstimate()}}
function stop(){token++;retakeId=null;endFeedback?.();endFeedback=null;if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;$('video').srcObject=null;if($('live').open)$('live').close();$('live').hidden=true;controlsUpdate();queueEstimate()}
$('live').addEventListener('cancel',e=>{e.preventDefault();stop();say('Camera stopped.')});$('stop').onclick=()=>{const review=retakeId===null&&$('quick').checked&&pages.length;stop();if(review){$('flow').focus({preventScroll:true});$('flow').scrollIntoView({block:'start'});say('Quick scan finished. Review your pages.')}else say('Camera stopped.');queueEstimate()};addEventListener('pagehide',stop);document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
$('video').onloadeddata=controlsUpdate
for(const input of document.querySelectorAll('[data-auto]'))input.onchange=()=>{autoEdges=input.checked;for(const box of document.querySelectorAll('[data-auto]'))box.checked=autoEdges}
$('camera').onclick=$('next-scan').onclick=()=>openCamera(false);$('retake').onclick=()=>openCamera(true)
function cameraLabels(){
  const replacing=retakeId!==null,multi=$('quick').checked&&!replacing
  $('quick-option').hidden=replacing;$('camera-page').textContent=replacing?'Retaking page '+(selected+1)+' of '+pages.length:multi?'Page '+(pages.length+1)+' / '+pages.length+' saved':'Page '+(pages.length+1)
  $('stop').textContent=multi&&pages.length?'Done':'Stop camera'
}
$('quick').onchange=cameraLabels
async function openCamera(retake){stop();if(!retake&&pages.length>=maxPages)return say('This PDF already has 24 pages.');retakeId=retake?current()?.id:null;const id=token;cameraLabels();$('live').hidden=false;$('camera-notice').hidden=false;$('live').showModal();queueEstimate();say('Waiting for camera permission…')
  try{if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera unavailable. Open this site over HTTPS or choose Add images.')
    const st=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:3264},height:{ideal:2448}},audio:false})
    if(id!==token||document.hidden){st.getTracks().forEach(t=>t.stop());return}stream=st;$('video').srcObject=st;await $('video').play();if(id!==token)return;controlsUpdate();say('Camera ready. Frame one page.');$('camera-notice').hidden=true;endFeedback=cameraFeedback($('video'),$('live-outline'),$('live-poly'),$('live-hint'),()=>autoEdges);$('capture').focus({preventScroll:true})
  }catch(e){if(id!==token)return;stop();say(e.name==='NotAllowedError'?'Camera access was not allowed. Choose Add images or allow camera access in your browser.':e.name==='NotFoundError'?'No camera found. Choose Add images instead.':(e.message||'Camera unavailable.')+' You can still add images.')}
}
async function decode(blob){const url=URL.createObjectURL(blob);try{const im=new Image();im.src=url;await im.decode();const [w,h]=scaled(im.naturalWidth,im.naturalHeight,3000);if(w<2||h<2)throw Error('Image is too small.');const c=canvas(w,h),g=c.getContext('2d',{willReadFrequently:true});g.fillStyle='white';g.fillRect(0,0,w,h);g.imageSmoothingQuality='high';g.drawImage(im,0,0,w,h);return c}finally{URL.revokeObjectURL(url)}}
function list(){const box=$('list');box.replaceChildren();pages.forEach((s,i)=>{const li=document.createElement('li'),b=document.createElement('button'),im=new Image();im.alt='';im.src=s.thumb;b.setAttribute('aria-current',String(i===selected));b.onclick=()=>run(()=>select(i));b.append(im,document.createTextNode('Page '+(i+1)));li.append(b);box.append(li)});$('session-count').textContent=pages.length+(pages.length===1?' page in your scan':' pages in your scan');$('count').textContent=pages.length+' '+(pages.length===1?'page':'pages');$('landing').hidden=pages.length>0;$('work').hidden=!pages.length;queueEstimate()}
async function add(c,replaceId=null){const at=replaceId===null?-1:pages.findIndex(p=>p.id===replaceId);if(replaceId!==null&&at<0)throw Error('The original page is no longer available.');if(at<0&&pages.length>=maxPages)throw Error('Limit reached: 24 pages per PDF.');const blob=await jpeg(c,.97);if(pages.reduce((s,p)=>s+p.blob.size,0)-(at<0?0:pages[at].blob.size)+blob.size>maxBytes)throw Error('This scan set is too large. Export it before starting another.');const t=canvas(...scaled(c.width,c.height,100));t.getContext('2d').drawImage(c,0,0,t.width,t.height);const detected=autoEdges?findPaper(c):null,valid=detected&&validQuad(detected),p={id:at<0?++serial:replaceId,blob,thumb:t.toDataURL('image/jpeg',.65),q:valid?detected:fullPage(),rot:0,filter:at<0?'original':pages[at].filter,edgeNote:valid?'Paper edges suggested. Check the corners before export.':autoEdges?'No clear paper outline found. Full page kept; drag the corners if needed.':'Auto-detect is off. Drag the corners if needed.'};if(at<0)pages.push(p);else pages[at]=p;await select(at<0?pages.length-1:at,c)}
$('capture').onclick=()=>run(async()=>{const v=$('video');if(!stream||!v.videoWidth)throw Error('Camera is not ready yet.');const c=canvas(...scaled(v.videoWidth,v.videoHeight,3000));c.getContext('2d').drawImage(v,0,0,c.width,c.height);const id=retakeId,session=token,keep=id===null&&$('quick').checked;if(!keep)stop();try{await add(c,id)}catch(e){if(keep)stop();throw e}if(keep&&session===token&&pages.length<maxPages){cameraLabels();say('Page captured. Take the next photo or choose Done to review.');return}if(keep&&session===token)stop();if(document.hidden)return;$('flow').focus({preventScroll:true});$('flow').scrollIntoView({block:'start'});say((id===null?'Page captured.':'Page retaken.')+' Choose Scan next page to continue or Finish & export.')})
$('finish').onclick=()=>{$('export-heading').focus({preventScroll:true});$('export-heading').scrollIntoView({block:'start'})};$('pick').onclick=$('pick-more').onclick=()=>{stop();$('files').click()}
$('files').onchange=()=>run(async()=>{const input=$('files'),files=[...input.files];input.value='';let good=0,bad=0,reason=''
  for(const f of files){try{if(pages.length>=maxPages)throw Error('24-page limit reached.');if(f.size>30*1024*1024)throw Error('Each image must be under 30 MB.');if(!['image/jpeg','image/png','image/webp'].includes(f.type))throw Error('Use JPG, PNG or WebP images.');await add(await decode(f));good++}catch(e){bad++;reason=e.message}}
  say(good+' '+(good===1?'page':'pages')+' added.'+(bad?' Skipped '+bad+'. '+reason:' Adjust corners or add another page.'))})
async function select(i,source){const p=pages[i];if(!p)return;const next=source||await decode(p.blob);selected=i;original=next;rotated=turn(original,p.rot);preview=false;list();draw()}
function draw(){const p=current();if(!p)return;const source=preview?project(rotated,p.q,p.filter,1200):rotated,display=$('canvas'),[w,h]=scaled(source.width,source.height,1200);showReview(preview?source:project(rotated,p.q,p.filter,1150),rotated);display.width=w;display.height=h;display.getContext('2d').drawImage(source,0,0,w,h);$('frame').style.setProperty('--frame-width',(600*w/h)+'px');$('edit-title').textContent=(preview?'Scan preview':'Adjust page')+' · '+(selected+1);$('help').textContent=preview?'This is how the cropped page will appear in the PDF.':'Drag the four corners to the edges of the paper. Use arrow keys on a corner for fine adjustments.';$('mode').textContent=preview?'Adjust corners':'Preview scan';$('mode').setAttribute('aria-pressed',String(preview));$('outline').hidden=preview;$('outline').style.display=preview?'none':'';$('handles').hidden=preview;$('flow-note').textContent=p.edgeNote||'Adjust the page below, scan another, or choose your export options.';$('filter').value=p.filter;position();queueEstimate()}
const names=['Top left','Top right','Bottom right','Bottom left']
function move(i,x,y){const p=current();if(!p||busy)return;const q=p.q.map(v=>v.slice());q[i]=[Math.min(1,Math.max(0,x)),Math.min(1,Math.max(0,y))];if(validQuad(q)){p.q=q;position();queueEstimate()}}
function position(){const q=current().q;$('polygon').setAttribute('points',q.map(([x,y])=>x*100+','+y*100).join(' '));[...$('handles').children].forEach((b,i)=>{b.style.left=q[i][0]*100+'%';b.style.top=q[i][1]*100+'%'})}
names.forEach((n,i)=>{const b=document.createElement('button');b.setAttribute('aria-label',n+' crop corner');b.onpointerdown=e=>{if(busy)return;b.setPointerCapture(e.pointerId);e.preventDefault()};b.onpointermove=e=>{if(!b.hasPointerCapture(e.pointerId))return;const r=$('frame').getBoundingClientRect();move(i,(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height)};b.onkeydown=e=>{const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(d){e.preventDefault();const [x,y]=current().q[i],k=e.shiftKey ? .025 : .005;move(i,x+k*d[0],y+k*d[1])}};$('handles').append(b)})
$('mode').onclick=()=>{preview=!preview;draw()};$('filter').onchange=()=>{current().filter=$('filter').value;preview=true;draw()};$('edges').onclick=()=>{const p=current(),q=findPaper(rotated);if(q&&validQuad(q)){p.q=q;p.edgeNote='Paper edges suggested. Check the corners before export.'}else{p.edgeNote='No clear outline found. Your current corners were kept.'}preview=false;draw();say(p.edgeNote)};$('reset').onclick=()=>{current().q=fullPage();current().edgeNote='Full page selected. Drag the corners to crop.';preview=false;draw()}
$('rotate').onclick=()=>{const p=current();p.rot=(p.rot+1)%4;p.q=[p.q[3],p.q[0],p.q[1],p.q[2]].map(([x,y])=>[1-y,x]);rotated=turn(original,p.rot);draw()}
for(const [id,d] of [['earlier',-1],['later',1]])$(id).onclick=()=>{const j=selected+d;if(!pages[j])return;[pages[j],pages[selected]]=[pages[selected],pages[j]];selected=j;list();draw();controlsUpdate()}
$('remove').onclick=()=>run(async()=>{pages.splice(selected,1);if(pages.length)await select(Math.min(selected,pages.length-1));else{selected=-1;original=rotated=null;$('canvas').width=$('canvas').height=1;list();requestAnimationFrame(()=>{if(!pages.length)$('camera').focus()})}say('Page removed.')})
// Keep preview, measured image bytes and export on the same transform/encoder path.
async function encodePage(p,preset){
  const base=await decode(p.blob);let src=null,scan=null
  try{src=turn(base,p.rot);const native=pagePixels(src,p.q);scan=project(src,p.q,p.filter,preset.limit);const blob=await jpeg(scan,preset.jpeg);return {scan,native,blob}}
  catch(e){if(scan)scan.width=scan.height=1;throw e}
  finally{base.width=base.height=1;if(src&&src!==base)src.width=src.height=1}
}
const bytesCache=new WeakMap();let measureGen=0,measureTimer=0,measuring=false
const measuredKey=(p,quality)=>[quality,p.rot,p.filter,...p.q.flat()].join('/')
const prettyBytes=n=>n<1000?n+' B':n<1000000?(n/1000).toFixed(n<10000?1:0)+' KB':(n/1000000).toFixed(2)+' MB'
function queueEstimate(){
  if(cachedExport && (cachedExport.key!==exportKey() || pages.some((p,i)=>cachedExport.pages[i]!==p.blob)))cachedExport=null
  const rev=++measureGen;clearTimeout(measureTimer)
  const out=$('size-estimate');delete out.dataset.bytes;out.textContent=pages.length?'Estimating PDF size...':'Estimated PDF size: waiting for pages.'
  if(!pages.length||busy||$('live').open||document.hidden)return
  measureTimer=setTimeout(()=>measure(rev),400)
}
async function measure(rev){
  if(rev!==measureGen||!pages.length||busy||$('live').open||document.hidden)return
  if(measuring){measureTimer=setTimeout(()=>measure(rev),150);return}
  measuring=true
  try{
    const quality=$('quality').value,preset=presets[quality]||presets.high,items=pages.slice();let total=950+items.length*330
    for(const p of items){if(rev!==measureGen)return;const key=measuredKey(p,quality),cache=bytesCache.get(p)||new Map();let n=cache.get(key)
      if(n===undefined){await new Promise(r=>setTimeout(r,0));if(rev!==measureGen)return
        const {scan,blob}=await encodePage({...p,q:p.q.map(v=>v.slice())},preset);n=blob.size;scan.width=scan.height=1;if(rev!==measureGen)return
        if(cache.size>=6)cache.delete(cache.keys().next().value);cache.set(key,n);bytesCache.set(p,cache)
      }total+=n
    }
    if(rev===measureGen){const out=$('size-estimate');out.dataset.bytes=String(total);out.textContent='Estimated PDF size: about '+prettyBytes(total)+($('ocr-enable').checked?' before the OCR text layer.':'.')}
  }catch{if(rev===measureGen)$('size-estimate').textContent='Size estimate unavailable. You can still download the PDF.'}
  finally{measuring=false}
}
$('quality').addEventListener('change',queueEstimate);$('ocr-enable').addEventListener('change',queueEstimate);document.addEventListener('visibilitychange',()=>{if(!document.hidden)queueEstimate()})

// Keep model/worker code out of normal image-only exports and estimates.
const deadline=(promise,ms,msg)=>{let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(msg)),ms)})]).finally(()=>clearTimeout(timer))}
let cachedExport=null
function exportKey(){return JSON.stringify([$('paper').value,$('quality').value,$('ocr-enable').checked,pages.map(p=>[p.id,p.rot,p.filter,p.q,p.blob.size])])}
function downloadScan(file){const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
// Reuse the exact finished PDF, including OCR, until the scan/settings change.
async function exportScan(target=null){
  stop();clearTimeout(measureTimer);measureGen++
  const key=exportKey()
  if(cachedExport?.key===key && pages.every((p,i)=>cachedExport.pages[i]===p.blob)){
    if(target)await openScanIn(target,cachedExport.file);else downloadScan(cachedExport.file)
    const msg=target?'Scan opened in '+scanTargets[target].label+'.':cachedExport.report
    say(msg);$('export-state').textContent=msg;return
  }
  cachedExport=null
  const preset=presets[$('quality').value]||presets.high,withText=$('ocr-enable').checked,fmt=$('paper').value,doc=await PDFDocument.create()
  doc.setTitle('Scanned document');doc.setCreator('HueKit Document Scanner')
  let session=null,closed=false,index=0,words=0,skipped=0,last=''
  const report=t=>{if(t!==last){last=t;say(t);$('export-state').textContent=t}}
  try{
    if(withText){
      report('Loading English OCR on this device...')
      const {createOcrSession}=await import('./ocr.js')
      const pending=createOcrSession({onProgress:m=>{if(closed)return;if(m.status==='recognizing text'&&index){const pc=Math.min(100,Math.max(0,Math.round((m.progress||0)*20)*5));report('Recognizing page '+index+' of '+pages.length+': '+pc+'%')}}})
      pending.then(s=>{if(closed)s.close().catch(()=>{})},()=>{})
      session=await deadline(pending,180000,'English OCR could not start in time.')
    }
    for(const [i,p] of pages.entries()){
      index=i+1;report('Preparing page '+index+' of '+pages.length+'...');await new Promise(r=>setTimeout(r,0))
      const {scan,native,blob}=await encodePage(p,preset)
      try{
        const img=await doc.embedJpg(await blob.arrayBuffer());let size=fmt==='letter'?[612,792]:[595.28,841.89]
        if(native[0]>native[1])size.reverse();if(fmt==='image')size=native.map(px=>px*.36)
        const page=doc.addPage(size),s=Math.min(size[0]/img.width,size[1]/img.height),w=img.width*s,h=img.height*s
        const placement={x:(size[0]-w)/2,y:(size[1]-h)/2,width:w,height:h};page.drawImage(img,placement)
        if(session){report('Recognizing page '+index+' of '+pages.length+'...');const stats=await deadline(session.addOcrLayer({doc,page,canvas:scan,placement}),180000,'English OCR timed out on page '+index+'.');words+=stats.words;skipped+=stats.skipped}
      }finally{scan.width=scan.height=1}
    }
    const file=new File([await doc.save()],'HueKit-scan.pdf',{type:'application/pdf'})
    const message='PDF ready. '+pages.length+' '+(pages.length===1?'page':'pages')+' exported.'+(withText?(words?' Added '+words+' searchable '+(words===1?'word.':'words.'):' No recognizable English words were found.')+(skipped?' Some unsupported characters could not be included.':''):'')
    cachedExport={key,pages:pages.map(p=>p.blob),file,report:message}
    report(message)
  }catch(e){if(withText){report('Searchable export failed. Your scans are still here. Try again, or turn off OCR to save an image PDF.');console.warn('Scanner OCR export unavailable',e?.name||'Error')}else{report('PDF export failed. Your scans are still here.');throw e}}
  finally{closed=true;if(session)await session.close().catch(()=>{})}
  if(!cachedExport)return
  if(target){await openScanIn(target,cachedExport.file);report('Scan opened in '+scanTargets[target].label+'.')}
  else downloadScan(cachedExport.file)
}
const startExport=target=>run(async()=>{try{await exportScan(target)}catch(e){$('export-state').textContent=e.message;throw e}})
$('save').onclick=()=>startExport(null)
for(const button of document.querySelectorAll('[data-workflow]'))button.onclick=()=>startExport(button.dataset.workflow)

controlsUpdate()

registerWorkflowReceiver('document-scanner',()=>!pages.length&&!busy&&!stream,async file=>{await run(async()=>{stop();await add(await decode(file));say('Image added. Adjust corners or add another page.')});return pages.length===1})
