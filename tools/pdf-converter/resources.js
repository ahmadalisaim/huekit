// Ship the optional PDF.js fonts, maps and image decoders alongside the worker.
// Only the resource requested for the open page is fetched, from the same origin.
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
export const converterResources = {
  name: 'huekit-converter-resources', apply: 'build',
  generateBundle() {
    for (const dir of ['standard_fonts','cmaps','wasm','iccs']) {
      for (const name of readdirSync(join(root, dir))) {
        this.emitFile({ type:'asset', fileName:'converter-resources/'+dir+'/'+name, source:readFileSync(join(root,dir,name)) })
      }
    }
  }
}