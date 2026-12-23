import assert from 'node:assert/strict'
import {enhance} from '../tools/document-scanner/enhance.js'
const w=1200,h=1600,src=new Uint8ClampedArray(w*h*4),off=(x,y)=>(y*w+x)*4
for(let y=0;y<h;y++)for(let x=0;x<w;x++){let b=228-76*Math.exp(-((x-320)**2)/85000)*(0.85+.15*Math.cos(y/h*3));const stroke=y%65>=40&&y%65<=43&&x%80>12&&x%80<65;b-=stroke?((y<800)?100:28):0;let i=off(x,y);src[i]=src[i+1]=src[i+2]=b;if(x>810&&x<930&&y>500&&y<525){src[i]=180;src[i+1]=45;src[i+2]=55}src[i+3]=255}
const smart=src.slice(),bw=src.slice(),start=performance.now();enhance(smart,w,h);enhance(bw,w,h,true);const pix=(a,x,y)=>a[off(x,y)],range=a=>Math.max(...[90,320,680,1030].map(x=>pix(a,x,200)))-Math.min(...[90,320,680,1030].map(x=>pix(a,x,200)));assert.ok(range(smart)<range(src)*.32);assert.ok(pix(smart,350,1020)-pix(smart,350,1015)>20);assert.equal(pix(bw,350,1015),0);assert.equal(pix(bw,350,1020),255);assert.ok(smart[off(850,510)]-smart[off(850,510)+1]>90)
for(const v of [180,230,252]){const a=new Uint8ClampedArray(128*128*4).fill(v);enhance(a,128,128,true);assert.ok(a.every((n,i)=>i%4===3||n===255))}
console.log('Background variation',range(src),'to',range(smart),'levels; faint strokes, colored stamp and flat paper passed. Both 1.92 MP transforms:',Math.round(performance.now()-start),'ms.')
