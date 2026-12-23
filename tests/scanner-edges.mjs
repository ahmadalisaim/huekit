import assert from 'node:assert/strict'
import {detectInLuma} from '../tools/document-scanner/edges.js'
const w=240,h=160
const image=()=>new Uint8Array(w*h).fill(35)
const fill=(im,left,top,right,bottom,luma)=>{for(let y=top;y<bottom;y++)for(let x=left;x<right;x++)im[y*w+x]=luma}
const single=image();fill(single,41,20,199,139,220);const q=detectInLuma(single,w,h)
assert.ok(q);assert.ok(Math.abs(q[0][0]*239-41)<1);assert.ok(Math.abs(q[2][1]*159-138)<1)
const double=image();fill(double,12,22,101,132,225);fill(double,138,22,226,132,225);assert.equal(detectInLuma(double,w,h),null)
const clipped=image();fill(clipped,30,0,180,131,230);assert.equal(detectInLuma(clipped,w,h),null)
const low=image();fill(low,40,20,199,139,52);assert.equal(detectInLuma(low,w,h),null)
console.log('Paper detection: clear sheet found; competing sheets, clipped sheet and low-contrast scene kept for manual crop.')
