import { registerWorkflowReceiver, chooseWorkflowFile } from '../../shared/workflow.js'
import { mountResultActions } from '../../shared/workflow-results.js'
import { bindDropzone } from '../../shared/dropzone.js'

const $ = id => document.getElementById(id)
const LIMIT = 30_000_000
const engineUrl = () => new URL('../../protect-pdf/index.js', document.baseURI).href

let worker = null
let timer = null
let downloadUrl = null
let unlockedFile = null
let inspected = null // { encrypted, needsPassword, pageCount }
let busyMode = '' // 'inspect' | 'decrypt' | ''

const status = text => { $('status').textContent = text }
const chosen = () => $('file').files[0]

const handoff = mountResultActions($('handoff'), {
  source: 'unlock-pdf',
  file: () => unlockedFile,
  status,
  layout: 'shelf',
  maxPills: 4,
  title: 'Open unlocked PDF in another tool',
})

function forget() {
  $('pass').value = ''
  $('pass').type = 'password'
  $('show').checked = false
}

function invalidateResult() {
  if (downloadUrl) URL.revokeObjectURL(downloadUrl)
  downloadUrl = null
  unlockedFile = null
  $('download').removeAttribute('href')
  $('result').hidden = true
  handoff.refresh()
}

function stopWorker() {
  clearTimeout(timer)
  worker?.terminate()
  worker = null
  busyMode = ''
}

function validPassword() {
  const p = $('pass').value
  if (/[\x00-\x1f\x7f]/.test(p) || new TextEncoder().encode(p).length > 127) return false
  if (!inspected || !inspected.encrypted) return false
  return inspected.needsPassword ? p.length > 0 : true
}

function updateUI() {
  const busy = Boolean(worker)
  const file = chosen()
  $('file').disabled = busy
  $('settings').disabled = busy || !file || !inspected || !inspected.encrypted
  $('run').disabled = busy || !file || !validPassword()
  $('clear').hidden = !file && !busy
  $('clear').textContent = busy ? 'Cancel' : 'Start over'

  const pill = $('lock-state')
  if (!file || !inspected) {
    pill.hidden = true
    pill.classList.remove('ok')
  } else if (!inspected.encrypted) {
    pill.hidden = false
    pill.classList.add('ok')
    pill.textContent = 'Not password-protected' + (inspected.pageCount ? ` · ${inspected.pageCount} ${inspected.pageCount === 1 ? 'page' : 'pages'}` : '')
  } else if (inspected.needsPassword) {
    pill.hidden = false
    pill.classList.remove('ok')
    pill.textContent = 'Password required to open'
    $('pass-legend').textContent = 'Enter the opening password'
    $('pass').placeholder = 'Enter the current password'
  } else {
    pill.hidden = false
    pill.classList.remove('ok')
    pill.textContent = 'Encrypted with permission restrictions (no open password required)'
    $('pass-legend').textContent = 'Owner password (optional)'
    $('pass').placeholder = 'Leave blank to remove restrictions'
  }
}

function reset() {
  stopWorker()
  forget()
  invalidateResult()
  inspected = null
  $('file').value = ''
  $('file-info').textContent = 'Up to 30 MB. Your original file stays unchanged.'
  status('')
  updateUI()
}

function runWorker(payload, onDone, timeoutMsg) {
  stopWorker()
  busyMode = payload.action
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    const active = worker
    const fail = msg => {
      if (worker !== active) return
      stopWorker()
      if (payload.action === 'decrypt') forget()
      status(msg)
      updateUI()
    }
    worker.onerror = () => fail('The local decryption engine could not run. No copy was created.')
    worker.onmessage = ({ data }) => {
      if (worker !== active) return
      stopWorker()
      onDone(data)
      updateUI()
    }
    timer = setTimeout(() => fail(timeoutMsg), 120000)
    worker.postMessage({ ...payload, engine: engineUrl() })
    updateUI()
  } catch {
    stopWorker()
    if (payload.action === 'decrypt') forget()
    status('The local engine could not start. No copy was created.')
    updateUI()
  }
}

function inspectChosen() {
  const f = chosen()
  if (!f) return
  inspected = null
  status('Checking encryption on this device…')
  runWorker(
    { action: 'inspect', file: f },
    data => {
      if (data.error) {
        inspected = null
        status(data.error)
        return
      }
      inspected = {
        encrypted: data.encrypted,
        needsPassword: data.needsPassword,
        pageCount: data.pageCount,
      }
      if (!data.encrypted) {
        status('This PDF is already unlocked — no password is needed.')
      } else if (data.needsPassword) {
        status('Enter the password for this PDF, then click Unlock PDF.')
        $('pass').focus()
      } else {
        status('This PDF has permission restrictions. Click Unlock PDF to create an unrestricted copy.')
      }
    },
    'Checking this file took too long. Try a smaller PDF.'
  )
}

$('file').onchange = () => {
  stopWorker()
  forget()
  invalidateResult()
  inspected = null
  const f = chosen()
  if (!f || !f.size || f.size > LIMIT) {
    reset()
    status('Choose a non-empty PDF up to 30 MB.')
    return
  }
  const sizeLabel = f.size < 1048576
    ? Math.max(1, Math.round(f.size / 1024)) + ' KB'
    : (f.size / 1048576).toFixed(1) + ' MB'
  $('file-info').textContent = `${f.name} · ${sizeLabel}`
  updateUI()
  inspectChosen()
}

$('show').onchange = () => {
  $('pass').type = $('show').checked ? 'text' : 'password'
}

$('pass').oninput = () => {
  invalidateResult()
  const p = $('pass').value
  if (new TextEncoder().encode(p).length > 127) {
    status('Use a password of no more than 127 UTF-8 bytes.')
  } else if (/[\x00-\x1f\x7f]/.test(p)) {
    status('Control characters are not supported.')
  } else {
    status('')
  }
  updateUI()
}

$('clear').onclick = reset

$('unlock-form').onsubmit = e => {
  e.preventDefault()
  if (worker || !chosen() || !validPassword()) return
  invalidateResult()
  const file = chosen()
  const password = $('pass').value
  forget()
  status('Removing password on this device…')
  runWorker(
    { action: 'decrypt', file, password },
    data => {
      if (data.error) {
        status(data.error)
        if (inspected?.needsPassword) $('pass').focus()
        return
      }
      const base = (file.name.replace(/\.pdf$/i, '') || 'Document').replace(/[\x00-\x1f<>:"|?*]/g, '-')
      const outName = base + '-unlocked.pdf'
      const blob = new Blob([data.output], { type: 'application/pdf' })
      unlockedFile = new File([blob], outName, { type: 'application/pdf' })
      downloadUrl = URL.createObjectURL(blob)
      $('download').href = downloadUrl
      $('download').download = outName
      $('result').hidden = false
      status('Ready. Password removed — your original file is unchanged.')
      handoff.refresh()
    },
    'This file took too long to process. No copy was created.'
  )
}

window.addEventListener('pagehide', reset)
updateUI()

bindDropzone(
  $('drop'),
  files => {
    if (files.length > 1) {
      status('Choose one PDF at a time.')
      return
    }
    if (files[0]) chooseWorkflowFile($('file'), files[0])
  },
  { disabled: () => Boolean(worker) }
)

registerWorkflowReceiver(
  'unlock-pdf',
  () => !chosen() && !worker,
  f => chooseWorkflowFile($('file'), f) && chosen()?.size === f.size
)
