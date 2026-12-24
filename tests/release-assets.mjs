import assert from 'node:assert/strict'
import {readFile,readdir,stat} from 'node:fs/promises'
import path from 'node:path'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {tools} from '../tools/catalog.js'
const dir=path.resolve(process.argv[2]||'dist'), remote=process.argv[3]
const files=[]
async function walk(base){for(const e of await readdir(path.join(dir,base),{withFileTypes:true})){const f=base?base+'/'+e.name:e.name;if(e.isDirectory())await walk(f);else files.push(f)}}
await walk('');const known=new Set(files)
assert.equal(tools.length,11);for(const t of tools)assert(known.has(t.path.slice(2)+'index.html'),t.title)
for(const f of files.filter(x=>x.endsWith('.html'))){const html=await readFile(path.join(dir,f),'utf8');for(const m of html.matchAll(/(?:src|href)="([^"#?]+)(?:[?#][^"]*)?"/g)){const ref=m[1];if(/^[a-z]+:/i.test(ref))continue;const resolved=path.posix.normalize(path.posix.join(path.posix.dirname(f),ref));assert(known.has(resolved)||known.has(path.posix.join(resolved,'index.html')),f+': '+ref)}}
if(remote){const queue=[...files];await Promise.all(Array.from({length:6},async()=>{while(queue.length){const f=queue.pop(),r=await fetch(new URL(f,remote),{signal:AbortSignal.timeout(60000)});assert(r.ok,'HTTP '+r.status+' '+f);const b=Buffer.from(await r.arrayBuffer());let expected=await readFile(path.join(dir,f));if(f.endsWith('.gz') && r.headers.get('content-encoding')?.includes('gzip') && !b.equals(expected))expected=gunzipSync(expected);assert.equal(createHash('sha256').update(b).digest('hex'),createHash('sha256').update(expected).digest('hex'),'Mismatched '+f)}}))}
console.log('Verified 11 routes and '+files.length+' production files'+(remote?' at '+remote:' from '+dir))
