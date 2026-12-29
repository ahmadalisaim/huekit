import { ACCENTS, computeTotals, formatMoney, buildInvoicePdf } from './pdf.js'
import { matrix, render as renderQr } from '../qr-code-generator/engine.js'
import { mountResultActions } from '../../shared/workflow-results.js'

const $ = id => document.getElementById(id)
const form = $('inv-form')
const itemsList = $('items-list')
const statusEl = $('status')
const downloadBtn = $('download-pdf')

let logo = null // { bytes: Uint8Array, type: string, url: string }
let busy = false
let dataGen = 0
let cached = null // { gen: number, file: File }

const say = (msg, warn = false) => {
  statusEl.textContent = msg
  statusEl.classList.toggle('warn', warn)
}

function isoDate(offsetDays = 0) {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return d.toISOString().slice(0, 10)
}

function accentColor() {
  const preset = form.elements.accentPreset.value
  return preset === 'Custom' ? form.elements.accentCustom.value : (ACCENTS[preset] || ACCENTS.Indigo)
}

function addItemRow({ description = '', qty = 1, rate = 0 } = {}) {
  const row = document.createElement('div')
  row.className = 'item-row'
  row.innerHTML = `
    <input class="desc-input" type="text" placeholder="Service or product description" maxlength="160" aria-label="Item description">
    <input class="qty-input" type="number" min="0" step="any" aria-label="Quantity">
    <input class="rate-input" type="number" min="0" step="0.01" aria-label="Unit price">
    <span class="item-amt"></span>
    <button type="button" class="rm-btn" aria-label="Remove item" title="Remove item">×</button>
  `
  row.querySelector('.desc-input').value = description
  row.querySelector('.qty-input').value = String(qty)
  row.querySelector('.rate-input').value = String(rate)
  row.querySelector('.rm-btn').onclick = () => {
    row.remove()
    if (!itemsList.children.length) addItemRow({ description: '', qty: 1, rate: 0 })
    refresh()
  }
  itemsList.append(row)
}

const PROFILE_KEY = 'huekit.invoice.profile.v1'

function buildSepaPayload({ fromName, sepaIban, sepaBic, number, total, currency, kind, paid }) {
  const iban = String(sepaIban || '').replace(/\s+/g, '').toUpperCase()
  const name = String(fromName || '').replace(/[\r\n]/g, ' ').trim().slice(0, 70)
  const bic = String(sepaBic || '').replace(/\s+/g, '').toUpperCase()
  const ref = String(number || '').replace(/[\r\n]/g, ' ').trim().slice(0, 140)
  if (currency !== 'EUR') return { error: 'SEPA payments require an invoice in EUR.' }
  if (kind === 'receipt' || paid) return { error: 'SEPA payment QR is unavailable for receipts or paid invoices.' }
  if (!name || !ref) return { error: 'Enter the payee name and invoice number.' }
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return { error: 'Enter your valid IBAN.' }
  let remainder = 0
  for (const c of iban.slice(4) + iban.slice(0, 4)) {
    const digits = /[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c
    for (const d of digits) remainder = (remainder * 10 + Number(d)) % 97
  }
  if (remainder !== 1) return { error: 'Check the IBAN checksum.' }
  if (bic && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic)) return { error: 'Enter a valid BIC, or leave it blank.' }
  if (!Number.isFinite(total) || total < 0.01 || total > 999999999.99) return { error: 'Enter a positive invoice total within the SEPA amount limit.' }
  const payload = ['BCD', '002', '1', 'SCT', bic, name, iban, 'EUR' + total.toFixed(2), '', '', ref].join('\n')
  if (new TextEncoder().encode(payload).length > 331) return { error: 'The SEPA QR fields are too long. Shorten the payee name or reference.' }
  return { payload }
}

function nextNumber(num) {
  const m = String(num || '').match(/^(.*?)(\d+)$/)
  if (!m) return num || 'INV-1001'
  const next = String(Number(m[2]) + 1).padStart(m[2].length, '0')
  return m[1] + next
}

function readData() {
  const f = form.elements
  const items = [...itemsList.querySelectorAll('.item-row')].map(row => ({
    description: row.querySelector('.desc-input').value,
    qty: Number(row.querySelector('.qty-input').value) || 0,
    rate: Number(row.querySelector('.rate-input').value) || 0,
  }))
  const base = {
    kind: f.kind.value,
    number: f.number.value,
    issueDate: f.issueDate.value,
    dueDate: f.dueDate.value,
    paymentMethod: f.paymentMethod.value,
    currency: f.currency.value,
    paper: f.paper.value,
    accent: accentColor(),
    paid: f.paid.checked,
    fromName: f.fromName.value,
    fromEmail: f.fromEmail.value,
    fromAddress: f.fromAddress.value,
    toName: f.toName.value,
    toEmail: f.toEmail.value,
    toAddress: f.toAddress.value,
    taxRate: Number(f.taxRate.value) || 0,
    discount: Number(f.discount.value) || 0,
    discountType: f.discountType.value,
    shipping: Number(f.shipping.value) || 0,
    notes: f.notes.value,
    qrMode: f.qrMode.value,
    sepaIban: f.sepaIban.value,
    sepaBic: f.sepaBic.value,
    qrValue: f.qrValue.value,
    qrLabel: f.qrLabel.value,
    items,
    logo: logo ? { bytes: logo.bytes, type: logo.type } : null,
  }
  if (base.qrMode === 'sepa') {
    const totals = computeTotals(base)
    const qr = buildSepaPayload({ ...base, total: totals.total })
    base.qrValue = qr.payload || ''
    base.qrError = qr.error || ''
    base.qrLabel = 'SEPA / EPC Transfer'
  }
  return base
}

function drawPreviewQr(value, label, subtitle) {
  const wrap = $('pv-qr-wrap')
  const trimmed = String(value || '').trim()
  if (!trimmed) {
    wrap.hidden = true
    return
  }
  try {
    const out = renderQr(matrix(trimmed, 'M'), '#15151a')
    const c = $('pv-qr')
    c.width = out.size
    c.height = out.size
    const g = c.getContext('2d')
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, out.size, out.size)
    g.fillStyle = '#15151a'
    for (const [x, y, w] of out.lines) g.fillRect(x * out.scale, y * out.scale, w * out.scale, out.scale)
    $('pv-qr-label').textContent = String(label || 'Scan to pay').trim() || 'Scan to pay'
    $('pv-qr-val').textContent = subtitle || trimmed
    wrap.hidden = false
  } catch {
    wrap.hidden = true
  }
}

function refresh() {
  dataGen++
  cached = null
  const data = readData()
  const isReceipt = data.kind === 'receipt'
  const totals = computeTotals(data)
  const fmt = n => formatMoney(n, data.currency)

  // Form toggles
  $('num-label').textContent = isReceipt ? 'Receipt #' : 'Invoice #'
  $('due-wrap').hidden = isReceipt
  $('method-wrap').hidden = !isReceipt
  $('paid-wrap').hidden = isReceipt
  $('to-heading').textContent = isReceipt ? 'Received from (Customer)' : 'Bill to (Client)'
  form.elements.accentCustom.hidden = form.elements.accentPreset.value !== 'Custom'
  $('qr-link-wrap').hidden = data.qrMode !== 'link'
  $('qr-sepa-wrap').hidden = data.qrMode !== 'sepa'
  $('sepa-validation').textContent = data.qrError || ''
  $('sepa-validation').hidden = !data.qrError
  downloadBtn.disabled = busy || Boolean(data.qrError)
  $('page-meta').textContent = (data.paper === 'letter' ? 'US Letter' : 'A4') + ' · PDF'

  // Line row amounts
  const domRows = [...itemsList.querySelectorAll('.item-row')]
  domRows.forEach((row, idx) => {
    row.querySelector('.item-amt').textContent = fmt(totals.items[idx]?.amount || 0)
  })

  // Apply accent color to preview elements
  const acc = data.accent
  $('pv-bar').style.background = acc
  $('pv-title').style.color = acc
  $('pv-due-total').style.color = acc
  $('pv-to-kicker').style.color = acc
  $('pv-notes-kicker').style.color = acc
  $('pv-tot-grand').style.background = acc
  for (const th of $('pv-thead-row').children) th.style.background = acc

  // Preview header
  $('pv-title').textContent = isReceipt ? 'RECEIPT' : 'INVOICE'
  $('pv-paid').hidden = !(isReceipt || data.paid)
  $('pv-from-name').textContent = data.fromName.trim() || 'Your Business'
  $('pv-from-sub').textContent = [data.fromEmail.trim(), data.fromAddress.trim()].filter(Boolean).join('\n')

  const metaLines = [
    `${isReceipt ? 'Receipt' : 'Invoice'} #: ${data.number.trim() || (isReceipt ? 'RCP-1001' : 'INV-1001')}`,
    data.issueDate ? `Date: ${data.issueDate}` : '',
    isReceipt
      ? (data.paymentMethod.trim() ? `Method: ${data.paymentMethod.trim()}` : '')
      : (data.dueDate ? `Due: ${data.dueDate}` : ''),
  ].filter(Boolean)
  $('pv-meta').textContent = metaLines.join('\n')

  // Preview Bill To + summary card
  $('pv-to-kicker').textContent = isReceipt ? 'RECEIVED FROM' : 'BILL TO'
  $('pv-to-name').textContent = data.toName.trim() || 'Client'
  $('pv-to-sub').textContent = [data.toEmail.trim(), data.toAddress.trim()].filter(Boolean).join('\n')
  $('pv-due-label').textContent = isReceipt || data.paid ? 'AMOUNT PAID' : 'AMOUNT DUE'
  $('pv-due-total').textContent = fmt(totals.total)

  // Preview table
  const tbody = $('pv-items')
  tbody.replaceChildren()
  for (const item of totals.items) {
    const tr = document.createElement('tr')
    const tdDesc = document.createElement('td')
    tdDesc.textContent = item.description || 'Line item'
    const tdQty = document.createElement('td')
    tdQty.className = 'num'
    tdQty.textContent = String(item.qty)
    const tdRate = document.createElement('td')
    tdRate.className = 'num'
    tdRate.textContent = fmt(item.rate)
    const tdAmt = document.createElement('td')
    tdAmt.className = 'num'
    tdAmt.textContent = fmt(item.amount)
    tr.append(tdDesc, tdQty, tdRate, tdAmt)
    tbody.append(tr)
  }

  // Preview totals
  const totRows = $('pv-tot-rows')
  totRows.replaceChildren()
  const appendTot = (label, value) => {
    const r = document.createElement('div')
    r.className = 'sheet-tot-row'
    const s1 = document.createElement('span')
    s1.textContent = label
    const s2 = document.createElement('span')
    s2.textContent = value
    r.append(s1, s2)
    totRows.append(r)
  }
  appendTot('Subtotal', fmt(totals.subtotal))
  if (totals.discountAmount > 0) {
    appendTot(data.discountType === 'fixed' ? 'Discount' : `Discount (${data.discount}%)`, '-' + fmt(totals.discountAmount))
  }
  if (totals.taxRate > 0) appendTot(`Tax / VAT (${totals.taxRate}%)`, fmt(totals.taxAmount))
  if (totals.shipping > 0) appendTot('Shipping / Fee', fmt(totals.shipping))

  $('pv-grand-label').textContent = isReceipt || data.paid ? 'TOTAL PAID' : 'TOTAL DUE'
  $('pv-grand-val').textContent = fmt(totals.total)

  // Notes & QR
  const hasNotes = Boolean(data.notes.trim())
  $('pv-notes-wrap').hidden = !hasNotes
  $('pv-notes').textContent = data.notes.trim()
  const qrSub = data.qrMode === 'sepa' ? data.sepaIban.trim().toUpperCase() : data.qrValue
  drawPreviewQr(data.qrValue, data.qrLabel, qrSub)

  handoff?.refresh()
}

function setBusy(on) {
  busy = on
  downloadBtn.disabled = on || Boolean(readData().qrError)
  downloadBtn.setAttribute('aria-busy', String(on))
}

async function generatePdf() {
  const gen = dataGen
  if (cached?.gen === gen) return cached.file
  const data = readData()
  if (data.qrError) throw Error(data.qrError)
  const file = await buildInvoicePdf(data)
  if (gen === dataGen) cached = { gen, file }
  return file
}

const handoff = mountResultActions($('handoff'), {
  source: 'invoice-generator',
  mime: 'application/pdf',
  enabled: () => !busy && !readData().qrError,
  file: generatePdf,
  status: msg => say(msg),
  busy: setBusy,
  layout: 'shelf',
  maxPills: 3,
  title: 'Open PDF in another tool',
})

function clearLogo() {
  if (logo?.url) URL.revokeObjectURL(logo.url)
  logo = null
  $('logo-file').value = ''
  $('logo-thumb').hidden = true
  $('logo-clear').hidden = true
  $('pv-logo').hidden = true
}

function applyLogoBytes(bytes, type) {
  clearLogo()
  const blob = new Blob([bytes], { type })
  const url = URL.createObjectURL(blob)
  logo = { bytes, type, url }
  $('logo-thumb').src = url
  $('logo-thumb').hidden = false
  $('logo-clear').hidden = false
  $('pv-logo').src = url
  $('pv-logo').hidden = false
}

$('logo-file').onchange = async e => {
  const f = e.target.files[0]
  e.target.value = ''
  if (!f) return
  if (!['image/png', 'image/jpeg'].includes(f.type) || f.size > 5 * 1024 * 1024) {
    say('Choose a PNG or JPEG logo under 5 MB.', true)
    return
  }
  applyLogoBytes(new Uint8Array(await f.arrayBuffer()), f.type)
  say('')
  refresh()
}

$('logo-clear').onclick = () => {
  clearLogo()
  refresh()
}

function logoDataUrl(maxBytes) {
  if (!logo?.bytes || logo.bytes.length > maxBytes) return ''
  let bin = ''
  for (let i = 0; i < logo.bytes.length; i += 8192) bin += String.fromCharCode(...logo.bytes.subarray(i, i + 8192))
  return `data:${logo.type};base64,${btoa(bin)}`
}

function restoreLogo(dataUrl) {
  if (!/^data:image\/(png|jpeg);base64,/.test(dataUrl || '')) return
  const [head, b64] = dataUrl.split(',')
  if (b64.length > Math.ceil(5 * 1024 * 1024 / 3) * 4) throw Error('Logo is too large.')
  const type = head.includes('jpeg') ? 'image/jpeg' : 'image/png'
  const bin = atob(b64)
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0))
  applyLogoBytes(bytes, type)
}

function syncProfileButtons() {
  let has = false
  try { has = Boolean(localStorage.getItem(PROFILE_KEY)) } catch {}
  $('clear-profile').hidden = !has
}

function loadSavedProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_KEY)
    if (!raw) return false
    const p = JSON.parse(raw)
    const f = form.elements
    if (p.fromName) f.fromName.value = p.fromName
    if (p.fromEmail) f.fromEmail.value = p.fromEmail
    if (p.fromAddress) f.fromAddress.value = p.fromAddress
    if (p.currency) f.currency.value = p.currency
    if (p.paper) f.paper.value = p.paper
    if (p.accentPreset) f.accentPreset.value = p.accentPreset
    if (p.accentCustom) f.accentCustom.value = p.accentCustom
    if (p.notes) f.notes.value = p.notes
    if (p.sepaIban) f.sepaIban.value = p.sepaIban
    if (p.sepaBic) f.sepaBic.value = p.sepaBic
    if (p.lastNumber) f.number.value = nextNumber(p.lastNumber)
    if (p.logoDataUrl) restoreLogo(p.logoDataUrl)
    return true
  } catch {
    return false
  }
}

$('save-profile').onclick = () => {
  const f = form.elements
  const savedLogo = logoDataUrl(250 * 1024)
  const profile = {
    fromName: f.fromName.value,
    fromEmail: f.fromEmail.value,
    fromAddress: f.fromAddress.value,
    currency: f.currency.value,
    paper: f.paper.value,
    accentPreset: f.accentPreset.value,
    accentCustom: f.accentCustom.value,
    notes: f.notes.value,
    sepaIban: f.sepaIban.value,
    sepaBic: f.sepaBic.value,
    lastNumber: f.number.value,
    logoDataUrl: savedLogo,
  }
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
    syncProfileButtons()
    say(logo && !savedLogo
      ? 'Business profile saved locally, without the logo (over 250 KB). Next invoice will increment from this saved number.'
      : 'Business profile saved locally in this browser. Next invoice will increment from this saved number.')
  } catch {
    say('Could not save business profile (storage unavailable or logo too large).', true)
  }
}

$('clear-profile').onclick = () => {
  try { localStorage.removeItem(PROFILE_KEY) } catch {}
  syncProfileButtons()
  say('Saved business profile cleared.')
}

$('save-draft').onclick = () => {
  const f = form.elements
  const draft = {
    version: 1,
    logoDataUrl: logoDataUrl(5 * 1024 * 1024),
    kind: f.kind.value,
    number: f.number.value,
    issueDate: f.issueDate.value,
    dueDate: f.dueDate.value,
    paymentMethod: f.paymentMethod.value,
    currency: f.currency.value,
    paper: f.paper.value,
    accentPreset: f.accentPreset.value,
    accentCustom: f.accentCustom.value,
    paid: f.paid.checked,
    fromName: f.fromName.value,
    fromEmail: f.fromEmail.value,
    fromAddress: f.fromAddress.value,
    toName: f.toName.value,
    toEmail: f.toEmail.value,
    toAddress: f.toAddress.value,
    taxRate: f.taxRate.value,
    discount: f.discount.value,
    discountType: f.discountType.value,
    shipping: f.shipping.value,
    notes: f.notes.value,
    qrMode: f.qrMode.value,
    qrValue: f.qrValue.value,
    qrLabel: f.qrLabel.value,
    sepaIban: f.sepaIban.value,
    sepaBic: f.sepaBic.value,
    items: [...itemsList.querySelectorAll('.item-row')].map(row => ({
      description: row.querySelector('.desc-input').value,
      qty: Number(row.querySelector('.qty-input').value) || 0,
      rate: Number(row.querySelector('.rate-input').value) || 0,
    })),
  }
  const blob = new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `huekit-draft-${(draft.number || 'invoice').replace(/[^\w-]+/g, '-')}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
  say('Draft JSON saved locally.')
}

$('load-draft').onchange = async e => {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  try {
    if (file.size > 8 * 1024 * 1024) throw Error('Draft is too large.')
    const draft = JSON.parse(await file.text())
    if (draft?.version !== 1 || !Array.isArray(draft.items) || !draft.items.length ||
        draft.items.length > 100 || !draft.items.every(it => it && typeof it === 'object')) throw Error('Invalid draft.')
    // A draft is its own document, not a patch over the current invoice.
    form.reset()
    clearLogo()
    if (draft.logoDataUrl) restoreLogo(draft.logoDataUrl)
    const f = form.elements
    for (const key of ['kind', 'number', 'issueDate', 'dueDate', 'paymentMethod', 'currency', 'paper', 'accentPreset', 'accentCustom', 'fromName', 'fromEmail', 'fromAddress', 'toName', 'toEmail', 'toAddress', 'taxRate', 'discount', 'discountType', 'shipping', 'notes', 'qrMode', 'qrValue', 'qrLabel', 'sepaIban', 'sepaBic']) {
      if (draft[key] !== undefined && f[key]) f[key].value = String(draft[key])
    }
    if (typeof draft.paid === 'boolean') f.paid.checked = draft.paid
    if (Array.isArray(draft.items) && draft.items.length) {
      itemsList.replaceChildren()
      for (const it of draft.items.slice(0, 100)) addItemRow(it)
    }
    say(`Loaded draft from ${file.name}.`)
    refresh()
  } catch {
    say('Could not load draft. Choose a valid HueKit invoice JSON file.', true)
  }
}

function initBlank() {
  form.reset()
  clearLogo()
  form.elements.issueDate.value = isoDate(0)
  form.elements.dueDate.value = isoDate(14)
  itemsList.replaceChildren()
  addItemRow({ description: '', qty: 1, rate: 0 })
  loadSavedProfile()
  syncProfileButtons()
  say('')
  refresh()
}

function loadSample() {
  const f = form.elements
  f.kind.value = 'invoice'
  f.number.value = 'INV-2026-042'
  f.issueDate.value = isoDate(0)
  f.dueDate.value = isoDate(14)
  f.currency.value = 'EUR'
  f.paper.value = 'a4'
  f.accentPreset.value = 'Indigo'
  f.paid.checked = false
  f.fromName.value = 'Studio North Design'
  f.fromEmail.value = 'billing@studionorth.example · +31 20 555 0199'
  f.fromAddress.value = 'Herengracht 420, 1017 BZ Amsterdam\nVAT: NL001234567B01'
  f.toName.value = 'Boreal Coffee Roasters'
  f.toEmail.value = 'ap@borealcoffee.example'
  f.toAddress.value = 'Witte de Withstraat 88, Rotterdam'
  f.taxRate.value = '21'
  f.discount.value = '5'
  f.discountType.value = 'percent'
  f.shipping.value = '0'
  f.notes.value = 'Please pay within 14 days.\nIBAN: NL00TEST0123456789 · Reference: INV-2026-042'
  f.qrMode.value = 'link'
  f.qrValue.value = 'https://pay.example.com/inv-2026-042'
  f.qrLabel.value = 'Scan to pay online'
  f.sepaIban.value = ''
  f.sepaBic.value = ''
  itemsList.replaceChildren()
  addItemRow({ description: 'Brand identity refresh & style guide', qty: 1, rate: 1200 })
  addItemRow({ description: 'Packaging design (3 SKUs)', qty: 3, rate: 220 })
  addItemRow({ description: 'Print-ready production files', qty: 2, rate: 95 })
  say('Sample invoice loaded. Edit any field or click Download PDF.')
  refresh()
}

form.addEventListener('input', e => {
  if (e.target.name === 'kind') {
    const cur = form.elements.number.value
    if (e.target.value === 'receipt' && /^INV-/i.test(cur)) {
      form.elements.number.value = cur.replace(/^INV-/i, 'RCP-')
    } else if (e.target.value === 'invoice' && /^RCP-/i.test(cur)) {
      form.elements.number.value = cur.replace(/^RCP-/i, 'INV-')
    }
  }
  refresh()
})

form.addEventListener('submit', e => e.preventDefault())
$('add-item').onclick = () => {
  addItemRow({ description: '', qty: 1, rate: 0 })
  itemsList.lastElementChild?.querySelector('.desc-input')?.focus()
  refresh()
}
$('load-sample').onclick = loadSample
$('reset-form').onclick = initBlank

downloadBtn.onclick = async event => {
  if (busy) return
  setBusy(true)
  say('Creating PDF on this device…')
  try {
    if (window.__huekitSaveInvoicePdf) {
      const saved = await window.__huekitSaveInvoicePdf(event, generatePdf)
      say(saved ? 'PDF saved.' : 'Save canceled. Your invoice is still here.')
      return
    }
    const file = await generatePdf()
    const url = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href = url
    a.download = file.name
    a.hidden = true
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
    say(`Downloaded ${file.name}.`)
  } catch (err) {
    say(err?.message || (typeof err === 'string' && err) || 'Could not create the PDF.', true)
  } finally {
    setBusy(false)
    handoff.refresh()
  }
}

window.addEventListener('pagehide', () => {
  clearLogo()
  cached = null
})

initBlank()
