export const maxPixels=32000000
function check(n,lo,hi,label){if(!Number.isInteger(n)||n<lo||n>hi)throw Error(label+' must be from '+lo+' to '+hi+'.');return n}
export function geometry(w,h,s){
 const [l,t,r,b]=s.crop.map(n=>check(n,0,99,'Each crop edge'))
 if(l+r>=100||t+b>=100)throw Error('Leave part of the image inside the crop.')
 const x=Math.min(w-1,Math.round(w*l/100)),y=Math.min(h-1,Math.round(h*t/100))
 const sw=Math.max(1,Math.round(w*(100-r)/100)-x),sh=Math.max(1,Math.round(h*(100-b)/100)-y)
 let width=sw,height=sh
 if(s.mode==='percent'){const ratio=check(s.percent,1,400,'Scale')/100;width=Math.round(sw*ratio);height=Math.round(sh*ratio)}
 if(s.mode==='pixels'){width=check(s.width,1,12000,'Width');height=check(s.height,1,12000,'Height');if(s.lock){const ratio=Math.min(width/sw,height/sh);width=Math.round(sw*ratio);height=Math.round(sh*ratio)}}
 width=Math.max(width,1);height=Math.max(height,1);if(width>16000||height>16000||width*height>maxPixels)throw Error('Output exceeds the 32 MP or 16,000 px limit.')
 return {x,y,sw,sh,width,height}
}
export async function inspect(file){
 const bytes=new Uint8Array(await file.arrayBuffer());const d=new DataView(bytes.buffer);const four=i=>String.fromCharCode(...bytes.slice(i,i+4))
 if(bytes.length>24&&d.getUint32(0)===0x89504e47&&d.getUint32(4)===0x0d0a1a0a){for(let i=8;i+12<=bytes.length;){const k=four(i+4);if(k==='acTL')throw Error('Animated PNG is not supported.');if(k==='IDAT')break;i+=12+d.getUint32(i)}return 'image/png'}
 if(bytes.length>20&&four(0)==='RIFF'&&four(8)==='WEBP'){if(four(12)==='VP8X'&&(bytes[20]&2))throw Error('Animated WebP is not supported.');return 'image/webp'}
 if(bytes.length>4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg'
 throw Error('Choose a still JPG, PNG or WebP.')
}
export async function transform(file,s,providedType){
 const type=providedType||await inspect(file),format=s.format==='original'?type:s.format
 if(!['image/jpeg','image/webp','image/png'].includes(format))throw Error('Unsupported output format.')
 const url=URL.createObjectURL(file),img=new Image(),c=document.createElement('canvas')
 try{img.src=url;await img.decode();const w=img.naturalWidth,h=img.naturalHeight
 if(w*h>maxPixels||Math.max(w,h)>16000)throw Error('Original exceeds the 32 MP or 16,000 px limit.')
 const {x,y,sw,sh,width,height}=geometry(w,h,s);c.width=width;c.height=height
 const g=c.getContext('2d');if(!g)throw Error('Image processing is unavailable.')
 if(format==='image/jpeg'){g.fillStyle='white';g.fillRect(0,0,width,height)}
 g.imageSmoothingQuality='high';g.drawImage(img,x,y,sw,sh,0,0,width,height)
 const blob=await new Promise(resolve=>c.toBlob(resolve,format,check(s.quality,1,100,'Quality')/100))
 if(!blob||blob.type!==format)throw Error('This browser cannot export this format. Choose PNG or JPG.')
 return {blob,width,height}
 }finally{URL.revokeObjectURL(url);img.removeAttribute('src');c.width=c.height=1}
}
export function outputName(name,type,used){let base=name.replace(/\.[^.]*$/,'').replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,'-').replace(/^[. ]+|[. ]+$/g,'').slice(0,80)||'image';if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base))base='image-'+base
 const ext=type==='image/jpeg'?'jpg':type.split('/')[1];let n=1,out;do{out=base+'-edited'+(n>1?'-'+n:'')+'.'+ext;n++}while(used.has(out.toLowerCase()));used.add(out.toLowerCase());return out
}