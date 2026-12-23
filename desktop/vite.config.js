import { mergeConfig } from 'vite'
import {readFileSync} from 'node:fs'
import base from '../vite.config.js'
export default mergeConfig(base,{
  base:'/',build:{outDir:'desktop-dist'},
  plugins:[{name:'desktop-workspace',transformIndexHtml:{order:'pre',handler(html,ctx){
    if(ctx.path==='/index.html')return readFileSync(new URL('./dashboard.html',import.meta.url),'utf8')
    return html.replace('</head>','<script type="module" src="/desktop/workspace.js"></script></head>')
  }}}]
})