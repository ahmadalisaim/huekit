import './hub-theme.js'
import './hero-tour.css'
import './hero-tour.js'
import '@fontsource-variable/manrope'
import { tools } from './tools/catalog.js'
import { toolId, readDiscovery, toggleFavorite, recordToolVisit, clearRecent, discoveryKey } from './tools/discovery.js'

const $ = selector => document.querySelector(selector)
const search = $('#tool-search'), categories = $('#tool-categories'), grid = $('#tool-grid')
const empty = $('#tool-empty'), status = $('#tool-status'), tray = $('#tool-shortcuts')
const pins = $('#pinned-tools'), recents = $('#recent-tools'), shortcutLinks = $('#shortcut-links')
const clear = $('#clear-recent'), byId = new Map(tools.map(tool => [toolId(tool), tool]))
const groups = [...new Set(tools.map(tool => tool.category))]
const groupNames = { PDF: 'PDF tools', Images: 'Image tools', Utilities: 'Utilities' }
let selected = 'All', shelf = null
const el = (tag, cls, label) => {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (label) node.textContent = label
  return node
}
const ns = 'http://www.w3.org/2000/svg'
const icons = {
  'hue-pdf':'M4 20h6l9-10-6-5L4 15v5zm7-13 6 5M3 22h18',
  'pdf-editor':'M5 3h10l4 4v5M5 3v18h7m3-18v5h5m-6 10 5-6 3 3-6 6-4 1z',
  'document-scanner':'M3 8V4h5m8 0h5v4M3 16v4h5m8 0h5v-4M7 9h10M7 12h10M7 15h7',
  'pdf-converter':'M3 7h15m-4-4 4 4-4 4m7 6H6m4-4-4 4 4 4',
  'reduce-pdf-size':'M3 3l6 6m-5 0h5V4m12 17-6-6m0 5v-5h5',
  'merge-pdf-images':'M5 3v4c0 3 1 4 4 6l3 2m7-12v4c0 3-1 4-4 6l-3 2m0 0v6m-4-4 4 4 4-4',
  'split-pdf':'M12 21v-6c0-4-4-5-7-8L3 5m0 5V5h5m4 10c0-4 4-5 7-8l2-2m-5 0h5v5',
  'protect-pdf':'M6 10h12v10H6zm2 0V7a4 4 0 0 1 8 0v3m-4 4v3',
  'image-toolkit':'M3 4h18v16H3zM4 17l5-5 4 4 3-3 5 5M14 9a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0',
  'background-remover':'M4 17 15 5l5 5-9 10H7zm6-6 5 5m-3 4h9',
  'qr-code-generator':'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h3v3h4v4h-3m-4-4v4',
  'batch-workspace':'M3 5h14v11H3zm4 14h13V9m-9 13h12V13',
  'unlock-pdf':'M6 10h12v10H6zm2 0V7a4 4 0 0 1 7.6-1.7M12 14v3',
  'passport-photo-maker':'M4 4h16v16H4zM12 11a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2zm-4.5 6.5c.8-2.2 2.4-3.3 4.5-3.3s3.7 1.1 4.5 3.3',
  'invoice-generator':'M6 3h12v18l-2.5-1.6L13 21l-2.5-1.6L8 21l-2-1.4zM9 8h6M9 12h6M9 16h4',
  star:'m12 3 2.8 5.7 6.3.9-4.55 4.45 1.08 6.27L12 17.36l-5.63 2.96 1.08-6.27L2.9 9.6l6.3-.9z'
}
function icon(name, cls = '') {
  const svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path')
  svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true')
  svg.setAttribute('focusable','false'); if (cls) svg.setAttribute('class', cls)
  path.setAttribute('d',icons[name] || 'M4 4h16v16H4zm4 6h8m-8 4h5')
  svg.append(path); return svg
}
for (const name of ['All', ...groups]) {
  const button = el('button', '', name)
  button.type = 'button'
  button.addEventListener('click', () => { selected = name; renderCatalog() })
  categories.append(button)
}
function renderShortcuts() {
  const { favorites, recent } = readDiscovery()
  tray.hidden = !favorites.length && !recent.length
  if (tray.hidden) { shelf = null; shortcutLinks.replaceChildren(); return }
  // Start with pins if available; keep the active view while it has entries.
  if (!shelf || !(shelf === 'favorites' ? favorites : recent).length) shelf = favorites.length ? 'favorites' : 'recent'
  pins.textContent = 'Pinned (' + favorites.length + ')'
  recents.textContent = 'Recent (' + recent.length + ')'
  pins.hidden = !favorites.length; recents.hidden = !recent.length
  pins.setAttribute('aria-pressed',String(shelf==='favorites')); recents.setAttribute('aria-pressed',String(shelf==='recent'))
  clear.hidden = shelf !== 'recent'
  shortcutLinks.replaceChildren(...(shelf === 'favorites' ? favorites : recent).map(id => {
    const item = byId.get(id), a = el('a','shortcut-link',item.title)
    a.href = item.path; a.dataset.tool = id; return a
  }))
}
pins.addEventListener('click',()=>{shelf='favorites';renderShortcuts()})
recents.addEventListener('click',()=>{shelf='recent';renderShortcuts()})
clear.addEventListener('click',()=>{
  clearRecent(); renderShortcuts()
  ;(tray.hidden ? search : pins).focus()
  $('#shortcut-status').textContent = 'Recently used tools cleared.'
})
function renderCatalog() {
  const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const matches = tools.filter(tool => (selected === 'All' || selected === tool.category) &&
    terms.every(term => [tool.title, tool.summary, tool.category, ...tool.keywords, ...(tool.badges || [])].join(' ').toLowerCase().includes(term)))
  for (const button of categories.children) button.setAttribute('aria-pressed', String(button.textContent === selected))
  const { favorites } = readDiscovery(), fragment = document.createDocumentFragment()
  for (const category of groups) {
    const members = matches.filter(t=>t.category===category)
    if (!members.length) continue
    const section = el('section','catalog-group'), head=el('div','group-heading'), heading=el('h3','',groupNames[category] || category)
    heading.id = 'category-' + groups.indexOf(category)
    section.setAttribute('aria-labelledby',heading.id)
    section.dataset.category = category
    head.append(heading,el('span','group-count',String(members.length)))
    const cards=el('div','group-cards')
    for (const item of members) {
      const id=toolId(item), isPinned=favorites.includes(id), tile=el('div','catalog-tile'+(isPinned?' is-pinned':'')), link=el('a','card')
      link.href=item.path;link.dataset.tool=id
      const symbol=el('span','card-icon');symbol.append(icon(id))
      const label=el('div','card-copy')
      label.append(el('h4','',item.title), el('p','',item.summary))
      if (item.badges?.length) {
        const badgeRow=el('div','card-badges')
        for (const badge of item.badges) badgeRow.append(el('span','card-badge',badge))
        label.append(badgeRow)
      }
      link.append(symbol,label)
      const pin=el('button','catalog-pin')
      pin.type='button';pin.dataset.pin=id;pin.setAttribute('aria-pressed',String(isPinned))
      pin.setAttribute('aria-label','Pin '+item.title); pin.title=(isPinned?'Unpin ':'Pin ')+item.title
      pin.append(icon('star'))
      pin.addEventListener('click',()=>{
        const s=toggleFavorite(id), on=s.favorites.includes(id)
        tile.classList.toggle('is-pinned',on)
        pin.setAttribute('aria-pressed',String(on));pin.title=(on?'Unpin ':'Pin ')+item.title
        if(on)shelf='favorites'
        renderShortcuts()
        $('#shortcut-status').textContent=item.title+(on?' pinned.':' unpinned.')
      })
      tile.append(link,pin);cards.append(tile)
    }
    section.append(head,cards);fragment.append(section)
  }
  grid.replaceChildren(fragment)
  empty.hidden = matches.length > 0
  status.textContent = matches.length === 1 ? '1 matching tool' : matches.length + ' matching tools'
}
search.addEventListener('input', renderCatalog)
$('#reset-filters').addEventListener('click', () => {
  selected = 'All';search.value = '';renderCatalog();search.focus()
})
const paths = new Map(tools.map(t=>[new URL(t.path,location.href).pathname,toolId(t)]))
function rememberLink(e) {
  if(e.type==='auxclick' && e.button!==1) return
  const link=e.target.closest('a[href]'); if(!link) return
  const url = new URL(link.href)
  if(url.origin !== location.origin) return
  const id=paths.get(url.pathname)
  if(id)recordToolVisit(id)
}
document.addEventListener('click',rememberLink)
document.addEventListener('auxclick',rememberLink)
try {
  const ref = new URL(document.referrer)
  if(ref.origin === location.origin && paths.has(ref.pathname)) recordToolVisit(paths.get(ref.pathname))
} catch { /* No same-origin referrer on a fresh visit. */ }
function show() {renderCatalog();renderShortcuts()}
window.addEventListener('pageshow',e=>{if(e.persisted)show()})
window.addEventListener('storage',e=>{if(e.key===discoveryKey||e.key===null)show()})
show()

// Keyboard shortcuts: '/' focuses catalog search; Ctrl+K / Cmd+K opens quick-jump palette.
const cmdDialog = $('#command-palette'), cmdInput = $('#cmd-input'), cmdList = $('#cmd-list')
const cmdOpen = $('#cmd-open'), cmdClose = $('#cmd-close'), cmdKbd = $('#cmd-kbd')
const isMac = /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)
if (cmdKbd) cmdKbd.textContent = isMac ? '⌘ K' : 'Ctrl K'
if (cmdOpen) cmdOpen.hidden = false
let cmdMatches = [], cmdIndex = 0

function isTypingTarget(node) {
  return Boolean(node && (node.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName)))
}

function renderPalette() {
  const terms = cmdInput.value.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const { favorites, recent } = readDiscovery()
  const favSet = new Set(favorites), recSet = new Set(recent)
  if (!terms.length) {
    const ordered = [...favorites, ...recent.filter(id => !favSet.has(id)), ...tools.map(toolId).filter(id => !favSet.has(id) && !recSet.has(id))]
    cmdMatches = ordered.map(id => byId.get(id)).filter(Boolean)
  } else {
    const q = terms.join(' ')
    cmdMatches = tools.filter(tool => terms.every(term => [tool.title, tool.summary, tool.category, ...tool.keywords, ...(tool.badges || [])].join(' ').toLowerCase().includes(term)))
      .sort((a, b) => {
        const at = a.title.toLowerCase(), bt = b.title.toLowerCase()
        const as = at.startsWith(q) ? 0 : at.includes(q) ? 1 : 2
        const bs = bt.startsWith(q) ? 0 : bt.includes(q) ? 1 : 2
        return as - bs
      })
  }
  cmdIndex = Math.min(cmdIndex, Math.max(0, cmdMatches.length - 1))
  cmdList.replaceChildren()
  if (!cmdMatches.length) {
    cmdInput.removeAttribute('aria-activedescendant')
    const li = el('li', 'cmd-empty', 'No matching tools')
    li.setAttribute('role', 'option'); li.setAttribute('aria-disabled', 'true')
    cmdList.append(li)
    return
  }
  cmdMatches.forEach((item, idx) => {
    const id = toolId(item), li = el('li', 'cmd-item')
    li.id = 'cmd-opt-' + idx; li.setAttribute('role', 'option')
    li.setAttribute('aria-selected', String(idx === cmdIndex))
    const a = el('a', 'cmd-link')
    a.href = item.path; a.tabIndex = -1; a.dataset.tool = id
    const ico = el('span', 'cmd-icon'); ico.append(icon(id))
    const copy = el('span', 'cmd-copy')
    copy.append(el('strong', '', item.title), el('span', '', item.summary))
    const tag = el('span', 'cmd-tag', favSet.has(id) ? 'Pinned' : item.category)
    a.append(ico, copy, tag); li.append(a)
    li.addEventListener('mouseenter', () => { cmdIndex = idx; syncPaletteSelection(false) })
    cmdList.append(li)
  })
  syncPaletteSelection(false)
}

function syncPaletteSelection(scroll) {
  const rows = [...cmdList.children]
  rows.forEach((row, idx) => row.setAttribute('aria-selected', String(idx === cmdIndex)))
  const active = rows[cmdIndex]
  if (active && cmdMatches.length) {
    cmdInput.setAttribute('aria-activedescendant', active.id)
    if (scroll) active.scrollIntoView({ block: 'nearest' })
  } else {
    cmdInput.removeAttribute('aria-activedescendant')
  }
}

function openPalette() {
  if (!cmdDialog) return
  if (cmdDialog.open) { cmdDialog.close(); return }
  cmdInput.value = ''; cmdIndex = 0; renderPalette()
  cmdDialog.showModal(); cmdInput.focus()
}

if (cmdOpen) cmdOpen.addEventListener('click', openPalette)
if (cmdClose) cmdClose.addEventListener('click', () => cmdDialog?.close())
if (cmdDialog) {
  cmdDialog.addEventListener('click', e => { if (e.target === cmdDialog) cmdDialog.close() })
  cmdInput.addEventListener('input', () => { cmdIndex = 0; renderPalette() })
  cmdInput.addEventListener('keydown', e => {
    if (!cmdMatches.length) return
    if (e.key === 'ArrowDown') { e.preventDefault(); cmdIndex = (cmdIndex + 1) % cmdMatches.length; syncPaletteSelection(true) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); cmdIndex = (cmdIndex - 1 + cmdMatches.length) % cmdMatches.length; syncPaletteSelection(true) }
    else if (e.key === 'Enter') {
      e.preventDefault()
      const item = cmdMatches[cmdIndex]
      if (!item) return
      recordToolVisit(toolId(item))
      cmdDialog.close()
      location.href = item.path
    }
  })
}

search.addEventListener('keydown', e => {
  if (e.key === 'Escape' && search.value) { e.preventDefault(); search.value = ''; renderCatalog() }
})

document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault(); openPalette(); return
  }
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !cmdDialog?.open && !isTypingTarget(document.activeElement)) {
    e.preventDefault()
    search.focus()
    search.select()
    search.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
})

