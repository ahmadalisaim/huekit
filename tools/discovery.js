import { tools } from './catalog.js'

export const discoveryKey = 'huekit.discovery.v1'
export const toolId = tool => String(tool?.path ?? '').split('/').filter(Boolean).at(-1) || ''
const allowed = new Set(tools.map(toolId))
const normalize = (entries, limit) => Array.isArray(entries)
  ? [...new Set(entries.filter(id => typeof id === 'string' && allowed.has(id)))].slice(0, limit)
  : []
const clean = value => ({ favorites: normalize(value?.favorites, allowed.size), recent: normalize(value?.recent, 5) })
let session = clean(null)
let useSession = false
// Keep tool slugs only. No filenames, file paths, timestamps or document data.
export function readDiscovery() {
  if (!useSession) {
    try {
      const raw = localStorage.getItem(discoveryKey)
      session = clean(raw ? JSON.parse(raw) : null)
    } catch { useSession = true }
  }
  return clean(session)
}
function update(change) {
  const next = clean(change(readDiscovery()))
  session = next
  if (!useSession) {
    try { localStorage.setItem(discoveryKey, JSON.stringify(next)) }
    catch { useSession = true }
  }
  return clean(next)
}
export function toggleFavorite(id) {
  if (!allowed.has(id)) return readDiscovery()
  return update(s => ({ ...s, favorites: s.favorites.includes(id) ? s.favorites.filter(item => item !== id) : [...s.favorites, id] }))
}
export function recordToolVisit(id) {
  if (!allowed.has(id)) return readDiscovery()
  return update(s => ({ ...s, recent: [id, ...s.recent.filter(item => item !== id)] }))
}
export const clearRecent = () => update(s => ({ ...s, recent: [] }))
