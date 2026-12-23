import {init} from './shell.js'
import { tools } from '../tools/catalog.js'
import './workspace.css'

// Local-only shortcuts. Never store document names, paths, or contents.
const root = document.createElement('dialog')
root.className = 'hk-launcher'
root.setAttribute('aria-labelledby','hk-launcher-title')
root.innerHTML = '<header><div><small>HUEKIT DESKTOP</small><h2 id="hk-launcher-title">Switch tools</h2></div><button type="button" aria-label="Close tool switcher">Close</button></header><label>Find a tool<input type="search" placeholder="Search six tools" autocomplete="off"></label><nav aria-label="Workspace tools"></nav><p>Switching tools leaves this page. Export your work first.</p>'
document.body.append(root)
const input = root.querySelector('input'), list = root.querySelector('nav')
const home = location.pathname === '/' || location.pathname === '/index.html'
const href = item => new URL(item.path+'index.html',location.origin+'/').href
function render(){
  const q = input.value.toLowerCase().trim()
  list.replaceChildren()
  for (const item of tools.filter(t=>(t.title+' '+t.keywords.join(' ')).toLowerCase().includes(q))) {
    const a=document.createElement('a'); a.href=href(item);a.textContent=item.title;list.append(a)
  }
  if(!list.children.length)list.textContent='No matching tools'
}
function open(){if(root.open)return;input.value='';render();root.showModal();input.focus()}
root.querySelector('button').onclick=()=>root.close()
root.onclick=e=>{if(e.target===root)root.close()}
input.oninput=render; input.onkeydown=e=>{if(e.key==='ArrowDown'){e.preventDefault();list.querySelector('a')?.focus()}else if(e.key==='Enter')list.querySelector('a')?.click()}
document.addEventListener('keydown',e=>{if(e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='k'){e.preventDefault();if(root.open)root.close();else open()}})
init(open)
// Make directory links explicit so WebView2 opens each packaged HTML entry.
document.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(!a||a.hasAttribute('download'))return;const u=new URL(a.href);if(u.origin!==location.origin||!u.pathname.endsWith('/')||u.hash)return;a.href=u.origin+u.pathname+'index.html'+u.search},true)
