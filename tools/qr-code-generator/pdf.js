// Put the current QR code on a PDF, entirely on this device.
// The code is drawn as one vector path (crisp at any print size, no seams);
// pdf-lib is loaded only when the user asks for a PDF.
const PAPER=Object.freeze({a4:[595.28,841.89],letter:[612,792]})
export const LAYOUTS=Object.freeze({single:{cols:1,rows:1},'2x3':{cols:2,rows:3},'3x4':{cols:3,rows:4},'4x5':{cols:4,rows:5}})
export const STAMP_SIZES=Object.freeze({small:54,medium:86,large:130})
export const POSITIONS=Object.freeze(['bottom-right','bottom-left','top-right','top-left','center'])
export const STAMP_LIMIT=100*1024*1024
const MARGIN=36, STAMP_MARGIN=24

const rgbOf=(rgb,hex)=>rgb(...hex.slice(1).match(/../g).map(c=>parseInt(c,16)/255))
// Module path in quiet-zone coordinates (one unit per module, y grows downward).
const modulePath=lines=>lines.map(([x,y,w])=>'M'+x+' '+y+'h'+w+'v1h-'+w+'z').join('')
const sideOf=output=>output.size/output.scale

// Draws the code with its white quiet zone so it stays scannable on any background.
function drawCode(page,{path,side,ink,white},x,y,size){
  page.drawRectangle({x,y,width:size,height:size,color:white})
  page.drawSvgPath(path,{x,y:y+size,scale:size/side,color:ink,borderWidth:0})
}

async function prepare(output,inkHex){
  const lib=await import('pdf-lib')
  return {lib,code:{path:modulePath(output.lines),side:sideOf(output),ink:rgbOf(lib.rgb,inkHex),white:lib.rgb(1,1,1)}}
}

// Captions are rendered by the browser so every script and emoji prints correctly.
async function captionPng(text,widthPt,heightPt){
  const k=4,c=document.createElement('canvas');c.width=Math.max(1,Math.round(widthPt*k));c.height=Math.max(1,Math.round(heightPt*k))
  const g=c.getContext('2d'),px=Math.round(c.height*.62);g.font='600 '+px+'px system-ui,"Segoe UI",sans-serif';g.fillStyle='#26222f';g.textAlign='center';g.textBaseline='middle'
  let label=text
  if(g.measureText(label).width>c.width*.96){while(label.length>1&&g.measureText(label+'…').width>c.width*.96)label=Array.from(label).slice(0,-1).join('');label+='…'}
  g.fillText(label,c.width/2,c.height/2)
  const blob=await new Promise(r=>c.toBlob(r,'image/png'));if(!blob)throw Error('Could not prepare the caption.')
  return new Uint8Array(await blob.arrayBuffer())
}

export async function buildSheet({output,ink,layout='single',paper='a4',caption=''}){
  if(!output)throw Error('Create a QR code first.')
  const {lib,code}=await prepare(output,ink),[W,H]=PAPER[paper]||PAPER.a4,{cols,rows}=LAYOUTS[layout]||LAYOUTS.single
  const doc=await lib.PDFDocument.create();doc.setTitle('HueKit QR code');doc.setCreator('HueKit QR Code Generator');doc.setProducer('HueKit')
  const page=doc.addPage([W,H]),single=cols*rows===1,gap=single?0:12,text=caption.trim().slice(0,80)
  const cellW=(W-2*MARGIN-gap*(cols-1))/cols,cellH=(H-2*MARGIN-gap*(rows-1))/rows
  const capH=text?(single?30:Math.max(11,Math.min(20,cellH*.12))):0,capGap=text?(single?14:4):0
  const pad=single?0:10,size=Math.min(cellW-2*pad,cellH-2*pad-capH-capGap,single?360:Infinity)
  const cap=text?await doc.embedPng(await captionPng(text,Math.min(cellW-2*pad,single?440:cellW),capH)):null
  const guide=lib.rgb(.78,.77,.82)
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
    const cellX=MARGIN+c*(cellW+gap),cellTop=H-MARGIN-r*(cellH+gap),block=size+capGap+capH
    const top=cellTop-(cellH-block)/2,x=cellX+(cellW-size)/2
    // Dashed cut guides make sticker sheets easy to trim.
    if(!single)page.drawRectangle({x:cellX,y:cellTop-cellH,width:cellW,height:cellH,borderColor:guide,borderWidth:.5,borderDashArray:[3,3]})
    drawCode(page,code,x,top-size,size)
    if(cap){const cw=cap.width/4;page.drawImage(cap,{x:cellX+(cellW-cw)/2,y:top-size-capGap-capH,width:cw,height:capH})}
  }
  return new File([await doc.save()],'huekit-qr-sheet.pdf',{type:'application/pdf'})
}

// Maps a square in the page's displayed (rotated) orientation back to unrotated PDF user space.
export function placeOnPage({box,rotation=0},position,requested){
  const r=((rotation%360)+360)%360,turned=r===90||r===270
  const vw=turned?box.height:box.width,vh=turned?box.width:box.height
  if (!(vw >= 18 && vh >= 18)) throw Error('A selected page is too small to stamp a readable code.')
  const margin=Math.max(0,Math.min(STAMP_MARGIN,(vw-18)/2,(vh-18)/2))
  const s=Math.min(requested,vw-2*margin,vh-2*margin)
  const left=margin,right=vw-margin-s,bottom=margin,top=vh-margin-s
  const [vx,vy]=position==='bottom-left'?[left,bottom]:position==='top-left'?[left,top]:position==='top-right'?[right,top]:position==='center'?[(vw-s)/2,(vh-s)/2]:[right,bottom]
  const w=box.width,h=box.height
  const [px,py]=r===90?[w-vy-s,vx]:r===180?[w-vx-s,h-vy-s]:r===270?[vy,h-vx-s]:[vx,vy]
  return {x:box.x+px,y:box.y+py,size:s}
}

export async function stampPdf(file,{output,ink,position='bottom-right',size='medium',pages='first'}){
  if(!output)throw Error('Create a QR code first.')
  if(!file||file.size>STAMP_LIMIT)throw Error('Choose a PDF up to 100 MB.')
  const {lib,code}=await prepare(output,ink)
  let doc
  try{doc=await lib.PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false})}
  catch(e){throw Error(/encrypt/i.test(e?.message||'')?'This PDF is password-protected. Remove its password, then try again.':'Could not read this PDF. Choose a different file.')}
  if(doc.isEncrypted)throw Error('This PDF is password-protected. Remove its password, then try again.')
  const n=lib.PDFName.of
  if(doc.context.enumerateIndirectObjects().some(([,x])=>x instanceof lib.PDFDict && (x.has(n('ByteRange'))||String(x.get(n('Type')))==='/Sig'||String(x.get(n('FT')))==='/Sig')))throw Error('Choose an unsigned PDF. Stamping would invalidate its digital signature.')
  let all;try{all=doc.getPages()}catch{throw Error('Could not read this PDF. Choose a different file.')}
  if(!all.length)throw Error('This PDF has no pages.')
  const chosen=pages==='all'?all:pages==='last'?[all[all.length-1]]:[all[0]]
  for(const page of chosen){
    const spot=placeOnPage({box:page.getCropBox(),rotation:page.getRotation().angle},position,STAMP_SIZES[size]||STAMP_SIZES.medium)
    drawCode(page,code,spot.x,spot.y,spot.size)
  }
  const base=(file.name||'document.pdf').split(/[\\/]/).pop().replace(/\.pdf$/i,'').replace(/[\x00-\x1f<>:"|?*]/g,'-').slice(0,100)||'document'
  return {file:new File([await doc.save()],base+'-qr.pdf',{type:'application/pdf'}),pages:chosen.length,total:all.length}
}
