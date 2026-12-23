import {readdir,readFile,access} from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const [build,release]=process.argv.slice(2);assert.ok(build&&release,'Usage: node tests/pages-assets.mjs dist PATH_TO_PAGES')
async function walk(dir,base=''){for(const ent of await readdir(path.join(dir,base),{withFileTypes:true})){const rel=path.join(base,ent.name);if(ent.isDirectory())await walk(dir,rel);else{const out=path.join(release,rel);await access(out);if(/\.html$/i.test(rel)){const source=await readFile(path.join(dir,rel),'utf8'),published=await readFile(out,'utf8');const refs=s=>[...s.matchAll(/(?:src|href)="([^"]+\.(?:m?js|css))"/g)].map(x=>x[1]).sort();assert.deepEqual(refs(published),refs(source),rel);for(const ref of refs(source))await access(path.resolve(path.dirname(out),ref))}}}}
await walk(build);console.log('Pages contains every built file and current HTML asset reference.')

