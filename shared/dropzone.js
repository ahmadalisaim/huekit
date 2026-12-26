// Shared flicker-free drag-and-drop binding for file input zones.
// Only reacts when real files are dragged (so internal list reordering never triggers .over).
function hasFiles(event) {
  const types = event.dataTransfer?.types
  if (!types) return false
  return Array.from(types).includes('Files')
}

export function bindDropzone(zone, onFiles, { disabled = () => false } = {}) {
  if (!zone || typeof onFiles !== 'function') return () => {}
  let depth = 0
  const clear = () => {
    depth = 0
    zone.classList.remove('over')
  }
  const onEnter = e => {
    if (!hasFiles(e) || disabled()) return
    e.preventDefault()
    depth++
    zone.classList.add('over')
  }
  const onOver = e => {
    if (!hasFiles(e) || disabled()) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    zone.classList.add('over')
  }
  const onLeave = () => {
    if (depth > 0) depth--
    if (depth === 0) zone.classList.remove('over')
  }
  const onDrop = e => {
    if (!hasFiles(e)) return
    e.preventDefault()
    clear()
    if (disabled()) return
    onFiles(Array.from(e.dataTransfer?.files || []))
  }
  zone.addEventListener('dragenter', onEnter)
  zone.addEventListener('dragover', onOver)
  zone.addEventListener('dragleave', onLeave)
  zone.addEventListener('drop', onDrop)
  window.addEventListener('blur', clear)
  window.addEventListener('dragend', clear)
  return () => {
    zone.removeEventListener('dragenter', onEnter)
    zone.removeEventListener('dragover', onOver)
    zone.removeEventListener('dragleave', onLeave)
    zone.removeEventListener('drop', onDrop)
    window.removeEventListener('blur', clear)
    window.removeEventListener('dragend', clear)
  }
}
