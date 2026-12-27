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

function readData() {
  const f = form.elements
  const items = [...itemsList.querySelectorAll('.item-row')].map(row => ({
    description: row.querySelector('.desc-input').value,
    qty: Number(row.querySelector('.qty-input').value) || 0,
    rate: Number(row.querySelector('.rate-input').value) || 0,
  }))
  return {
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
    qrValue: f.qrValue.value,
    qrLabel: f.qrLabel.value,
    items,
    logo: logo ? { bytes: logo.bytes, type: logo.type } : null,
  }
}

function drawPreviewQr(value, label) {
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
    $('pv-qr-val').textContent = trimmed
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
  drawPreviewQr(data.qrValue, data.qrLabel)

  handoff?.refresh()
}

function setBusy(on) {
  busy = on
  downloadBtn.disabled = on
  downloadBtn.setAttribute('aria-busy', String(on))
}

async function generatePdf() {
  const gen = dataGen
  if (cached?.gen === gen) return cached.file
  const file = await buildInvoicePdf(readData())
  if (gen === dataGen) cached = { gen, file }
  return file
}

const handoff = mountResultActions($('handoff'), {
  source: 'invoice-generator',
  mime: 'application/pdf',
  enabled: () => !busy,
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

$('logo-file').onchange = async e => {
  const f = e.target.files[0]
  e.target.value = ''
  if (!f) return
  if (!['image/png', 'image/jpeg'].includes(f.type) || f.size > 5 * 1024 * 1024) {
    say('Choose a PNG or JPEG logo under 5 MB.', true)
    return
  }
  const bytes = new Uint8Array(await f.arrayBuffer())
  clearLogo()
  const url = URL.createObjectURL(f)
  logo = { bytes, type: f.type, url }
  $('logo-thumb').src = url
  $('logo-thumb').hidden = false
  $('logo-clear').hidden = false
  $('pv-logo').src = url
  $('pv-logo').hidden = false
  say('')
  refresh()
}

$('logo-clear').onclick = () => {
  clearLogo()
  refresh()
}

function initBlank() {
  form.reset()
  clearLogo()
  form.elements.issueDate.value = isoDate(0)
  form.elements.dueDate.value = isoDate(14)
  itemsList.replaceChildren()
  addItemRow({ description: '', qty: 1, rate: 0 })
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
  f.qrValue.value = 'https://pay.example.com/inv-2026-042'
  f.qrLabel.value = 'Scan to pay online'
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

downloadBtn.onclick = async () => {
  if (busy) return
  setBusy(true)
  say('Creating PDF on this device…')
  try {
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
    say(err?.message || 'Could not create the PDF.', true)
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
