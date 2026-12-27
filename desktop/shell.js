import {readDiscovery,toggleFavorite,recordToolVisit} from '../tools/discovery.js'
import appConfig from '../src-tauri/tauri.conf.json'
import {mountUpdater} from './updater.js'
import {isTauri} from '@tauri-apps/api/core'
import {getCurrentWindow} from '@tauri-apps/api/window'
import {tools} from '../tools/catalog.js'
const home=location.pathname==='/'||location.pathname==='/index.html'
const current=tools.find(t=>location.pathname.includes(t.path.slice(1)))
const slug=t=>t.path.split('/')[2], dest=t=>'#/tools/'+slug(t)
const el=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label)n.textContent=label;return n}
const groups=[['Create & edit',['pdf-editor','hue-pdf','invoice-generator']],['Capture & combine',['document-scanner','merge-pdf-images','split-pdf']],['Export & optimize',['batch-workspace','pdf-converter','reduce-pdf-size','protect-pdf','unlock-pdf']],['Images & codes',['image-toolkit','background-remover','passport-photo-maker','qr-code-generator']]]
const paths={'batch-workspace':'M3 5h12v10H3z M6 18h12V8 M9 21h12V11','split-pdf':'M12 21v-7 M12 14L5 7V3 M5 7H2 M12 14l7-7V3 M19 7h3','image-toolkit':'M3 4h18v16H3z M4 17l5-6 4 4 3-4 5 6 M15 8h1','background-remover':'M4 3h7 M15 3h5v5 M20 12v8h-7 M9 20H4v-5 M4 11V7 M7 16l8-9 4 4-8 9','passport-photo-maker':'M4 4h16v16H4z M12 11a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z M7.5 17.5c.8-2.2 2.4-3.3 4.5-3.3s3.7 1.1 4.5 3.3','qr-code-generator':'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h3v3h4v4h-3 M14 20v1','invoice-generator':'M6 3h12v18l-2.5-1.6L13 21l-2.5-1.6L8 21l-2-1.4z M9 8h6 M9 12h6 M9 16h4','protect-pdf':'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3','unlock-pdf':'M5 10h14v11H5z M8 10V7a4 4 0 0 1 7.6-1.7 M12 14v3',panel:'M3 4h18v16H3z M9 4v16',home:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z','pdf-editor':'M5 4h9l5 5v4 M5 4v16h7 M14 4v5h5 M13 18l6-6 2 2-6 6-3 1z','hue-pdf':'M12 3S5 10 5 15a7 7 0 0 0 14 0c0-5-7-12-7-12z M8 15a4 4 0 0 0 4 4','document-scanner':'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5 M4 12h16','merge-pdf-images':'M4 4h6v7l3 3 M20 4h-6v7l-3 3 M12 13v8 M8 17l4 4 4-4','pdf-converter':'M4 7h15 M15 3l4 4-4 4 M20 17H5 M9 13l-4 4 4 4','reduce-pdf-size':'M3 3l7 7 M10 4v6H4 M21 21l-7-7 M14 20v-6h6',search:'M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',theme:'M20 14a8 8 0 0 1-10-10 9 9 0 1 0 10 10',go:'M6 12h12 M13 7l5 5-5 5'}
function icon(k){const s=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS(s.namespaceURI,'path');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.setAttribute('class','hk-glyph');p.setAttribute('d',paths[k]);s.append(p);return s}
// This Help belongs to the persistent desktop chrome. Reuse the bundled
// converter's static notice text and links without duplicating them in the shell.
function mountConverterHelp(actions){
 const button=el('button','hk-chrome-button hk-help-open');button.id='hk-converter-help';button.type='button';button.title='Help and about';button.hidden=true;button.disabled=true
 button.setAttribute('aria-label',button.title);button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','hk-converter-help-panel');button.setAttribute('aria-expanded','false')
 button.innerHTML='<svg class="hk-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.3 9a2.8 2.8 0 1 1 4.7 2c-1.1.9-2 1.3-2 3m0 3h.01"/></svg>'
 const panel=el('section','hk-converter-help-panel');panel.id='hk-converter-help-panel';panel.setAttribute('popover','auto');panel.setAttribute('role','dialog');panel.setAttribute('aria-labelledby','hk-converter-help-title')
 const header=el('div','hk-help-heading'),title=el('h2','','About PDF Converter'),close=el('button','hk-chrome-button hk-help-close','Close')
 title.id='hk-converter-help-title';close.type='button';header.append(title,close);const content=el('div','hk-help-content');panel.append(header,content);document.body.append(panel);actions.append(button)
 const opened=()=>panel.matches(':popover-open')
 close.onclick=()=>{if(opened())panel.hidePopover();button.focus()}
 panel.addEventListener('toggle',()=>button.setAttribute('aria-expanded',String(opened())))
 button.onclick=()=>{
  if(opened()){panel.hidePopover();return}
  const source=document.querySelector('#hk-tool-frame')?.contentDocument?.querySelector('#help-panel')
  if(!source)return
  const p=el('p','',source.querySelector('p')?.textContent||'Files are processed locally.')
  const h3=el('h3','','Licenses and notices'),links=el('div','hk-help-notices')
  for(const a of source.querySelectorAll('.notice-links a')){const link=el('a','',a.textContent),url=new URL(a.getAttribute('href'),source.ownerDocument.baseURI);if(url.origin!==location.origin)continue;link.href=url.href;link.setAttribute('download','');links.append(link)}
  content.replaceChildren(p,h3,links);panel.showPopover()
 }
 return {setActive(id){if(opened())panel.hidePopover();button.hidden=id!=='pdf-converter';button.disabled=true},ready(){if(!button.hidden)button.disabled=false}}
}

export function init(open){
const doc=document.documentElement;doc.classList.add('hk-frame');const rail=el('div','hk-rail');rail.setAttribute('role','navigation');rail.setAttribute('aria-label','Tool navigation')
const brand=el('a','hk-brand');brand.href='#/';brand.innerHTML='<img src="/hub-mark.svg" width="36" height="36" alt=""><span>HueKit<small>DESKTOP</small></span>';rail.append(brand)
function nav(label,id,url,selected){const a=el('a','hk-nav');a.href=url;a.title=label;a.setAttribute('aria-label',label);if(selected)a.setAttribute('aria-current','page');a.append(icon(id),el('span','',label));return a}
rail.append(nav('Workbench','home','#/',home))
for(const [title,ids] of groups){rail.append(el('div','hk-section',title));for(const id of ids){const t=tools.find(t=>slug(t)===id);rail.append(nav(t.title,id,dest(t),current===t))}}
const local=el('div','hk-local');local.innerHTML='<i></i><span>Local workspace<small>Windows edition</small></span>';const edition='Windows edition · v'+appConfig.version;local.querySelector('small').textContent=edition;local.title=edition;local.setAttribute('aria-label','Local workspace, '+edition);local.tabIndex=0;rail.append(local)
const bar=el('div','hk-top');bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','Workspace controls')
const name=el('div','hk-location');name.append(el('span','','Workspace'),el('b','','/'),el('strong','',current?.title||'Overview'))
const compactScreen=matchMedia('(max-width:1050px)'),key='huekit.desktop.railCompact'
let compact=false;try{compact=localStorage.getItem(key)==='1'}catch{}
rail.id='hk-navigation';const toggle=el('button','hk-chrome-button hk-rail-toggle');toggle.type='button';toggle.setAttribute('aria-controls',rail.id)
toggle.append(icon('panel'));function sync(){doc.classList.toggle('hk-collapsed',compact);const collapsed=compact||compactScreen.matches;toggle.setAttribute('aria-expanded',String(!collapsed));toggle.disabled=compactScreen.matches;toggle.setAttribute('aria-label',compactScreen.matches?'Sidebar collapsed for this window':collapsed?'Expand sidebar':'Collapse sidebar');toggle.title=toggle.getAttribute('aria-label')}
toggle.onclick=()=>{compact=!compact;try{localStorage.setItem(key,compact?'1':'0')}catch{}sync()};compactScreen.addEventListener('change',sync);sync()
const left=el('div','hk-bar-left');left.append(toggle,name);

const actions=el('div','hk-actions');const sw=el('button','hk-chrome-button hk-switch-tools');sw.type='button';sw.title='Switch tools (Ctrl+K)';sw.append(icon('search'),el('span','','Switch tools'),el('kbd','','Ctrl K'));sw.onclick=open
const mode=el('button','hk-chrome-button hk-theme');mode.type='button';mode.append(icon('theme'));function theme(dark){if(isTauri())getCurrentWindow().setTheme(dark?'dark':'light').catch(()=>console.warn('Windows title-bar theme is unavailable'));doc.classList.toggle('hk-night',dark);mode.title=dark?'Use light workspace':'Use dark workspace';mode.setAttribute('aria-label',mode.title);mode.setAttribute('aria-pressed',String(dark))}
let night=false;try{night=localStorage.getItem('theme')==='dark'}catch{}theme(night)
function syncTheme(){const embedded=document.querySelector('#hk-tool-frame')?.contentDocument;if(embedded?.location.pathname.split('/').includes('hue-pdf')&&embedded.body.classList.contains('dark')!==doc.classList.contains('hk-night'))embedded.querySelector('#theme')?.click()}
mode.onclick=()=>{const dark=!doc.classList.contains('hk-night');theme(dark);syncTheme();try{localStorage.setItem('theme',dark?'dark':'')}catch{}}

actions.append(sw);const converterHelp=mountConverterHelp(actions);actions.append(mode);mountUpdater(actions);bar.append(left,actions);document.body.prepend(rail,bar)
let redraw=()=>{}
if(home){const grid=document.querySelector('#tool-grid'),input=document.querySelector('#tool-search'),empty=document.querySelector('#tool-empty'),status=document.querySelector('#tool-status');let view='all';
const filters=el('div','hk-library-filters');filters.setAttribute('role','group');filters.setAttribute('aria-label','Tool groups');
for(const [id,label] of [['all','All tools'],['favorites','Favorites'],['recent','Recent'],['PDF','PDF'],['Images','Images'],['Utilities','Utilities']]){const b=el('button','',label);b.type='button';b.dataset.view=id;b.onclick=()=>{view=id;draw()};filters.append(b)}grid.before(filters);
function draw(){grid.replaceChildren();const state=readDiscovery(),order=state.recent;let matches=0;
for(const b of filters.children)b.setAttribute('aria-pressed',String(b.dataset.view===view));for(const [category,ids] of groups)for(const id of ids){const t=tools.find(t=>slug(t)===id);if(view==='favorites'&&!state.favorites.includes(id)||view==='recent'&&!order.includes(id)||!['all','favorites','recent'].includes(view)&&t.category!==view)continue;if(![t.title,t.summary,...t.keywords,...(t.badges||[])].join(' ').toLowerCase().includes(input.value.toLowerCase().trim()))continue;matches++;const a=el('a','hk-card');a.href=dest(t);a.dataset.group=String(groups.findIndex(g=>g[0]===category));const badge=el('span','hk-badge');badge.append(icon(id));const arrow=el('span','hk-card-go');arrow.append(icon('go'));a.append(badge,arrow,el('small','',category),el('h3','',t.title),el('p','',t.summary));if(t.badges?.length){const chips=el('div','hk-card-chips');for(const ch of t.badges)chips.append(el('span','hk-card-chip',ch));a.append(chips)}const wrap=el('div','hk-card-wrap');if(view==='recent')wrap.style.order=String(order.indexOf(id));const pin=el('button','hk-pin',state.favorites.includes(id)?'★':'☆');pin.type='button';pin.setAttribute('aria-pressed',String(state.favorites.includes(id)));pin.title=(state.favorites.includes(id)?'Unpin ':'Pin ')+t.title;pin.setAttribute('aria-label',pin.title);pin.onclick=()=>{toggleFavorite(id);draw();(grid.querySelector('[data-fav="'+id+'"]')||filters.querySelector('[aria-pressed=true]')).focus()};pin.dataset.fav=id;wrap.append(a,pin);grid.append(wrap)}empty.hidden=!!matches;status.textContent=matches+' matching tools'}input.oninput=draw;document.querySelector('#reset-filters').onclick=()=>{input.value='';view='all';draw();input.focus()};redraw=draw;draw()}
return {syncTheme,ready:(id)=>{converterHelp.ready();if(id)recordToolVisit(id);redraw()},setActive(id){converterHelp.setActive(id);const active=tools.find(t=>slug(t)===id);name.querySelector('strong').textContent=active?.title||'Overview';for(const a of rail.querySelectorAll('.hk-nav')){if(a.getAttribute('href')===(active?dest(active):'#/'))a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')}}}

}