// Local Invoice & Receipt PDF generator using lazy-loaded pdf-lib and HueKit's vector QR encoder.
import { matrix, render } from '../qr-code-generator/engine.js'

export const CURRENCIES = Object.freeze({
  USD: { symbol: '$', decimals: 2, label: 'USD ($)' },
  EUR: { symbol: '€', decimals: 2, label: 'EUR (€)' },
  GBP: { symbol: '£', decimals: 2, label: 'GBP (£)' },
  CAD: { symbol: 'CA$', decimals: 2, label: 'CAD (CA$)' },
  AUD: { symbol: 'A$', decimals: 2, label: 'AUD (A$)' },
  CHF: { symbol: 'CHF ', decimals: 2, label: 'CHF' },
  JPY: { symbol: '¥', decimals: 0, label: 'JPY (¥)' },
  INR: { symbol: '₹', decimals: 2, label: 'INR (₹)' },
})

export const ACCENTS = Object.freeze({
  Indigo: '#5c3cc4',
  Slate: '#2c3e50',
  Forest: '#186346',
  Burgundy: '#84284c',
  Ocean: '#1a5f8a',
})

const PAPER = Object.freeze({
  a4: [595.28, 841.89],
  letter: [612, 792],
})

const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100

export function formatMoney(amount, code = 'USD') {
  const c = CURRENCIES[code] || CURRENCIES.USD
  const n = Number.isFinite(amount) ? amount : 0
  const neg = n < 0
  const abs = Math.abs(n)
  const fixed = abs.toLocaleString('en-US', {
    minimumFractionDigits: c.decimals,
    maximumFractionDigits: c.decimals,
  })
  return (neg ? '-' : '') + c.symbol + fixed
}

export function computeTotals(data) {
  const items = (data.items || []).map(row => {
    const qty = Math.max(0, Number(row.qty) || 0)
    const rate = Math.max(0, Number(row.rate) || 0)
    return {
      description: String(row.description || '').trim(),
      qty,
      rate,
      amount: round2(qty * rate),
    }
  })
  const subtotal = round2(items.reduce((sum, r) => sum + r.amount, 0))
  const discountVal = Math.max(0, Number(data.discount) || 0)
  const discountAmount = data.discountType === 'fixed'
    ? round2(Math.min(subtotal, discountVal))
    : round2(subtotal * Math.min(100, discountVal) / 100)
  const taxable = Math.max(0, round2(subtotal - discountAmount))
  const taxRate = Math.max(0, Math.min(100, Number(data.taxRate) || 0))
  const taxAmount = round2(taxable * taxRate / 100)
  const shipping = Math.max(0, round2(Number(data.shipping) || 0))
  const total = round2(taxable + taxAmount + shipping)
  return { items, subtotal, discountAmount, taxRate, taxAmount, shipping, total }
}

function hexToRgb(rgb, hex) {
  const clean = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex : ACCENTS.Indigo
  const [r, g, b] = clean.slice(1).match(/../g).map(x => parseInt(x, 16) / 255)
  return rgb(r, g, b)
}

function canEncode(font, text) {
  try {
    font.encodeText(text)
    return true
  } catch {
    return false
  }
}

async function renderUnicodePng(text, { size, bold, colorHex, maxWidth }) {
  if (typeof document === 'undefined') return null
  const scale = 3
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const fontSpec = `${bold ? '700' : '400'} ${Math.round(size * scale)}px system-ui, "Segoe UI", sans-serif`
  ctx.font = fontSpec
  const measured = Math.ceil(ctx.measureText(text).width)
  const maxPx = maxWidth ? Math.ceil(maxWidth * scale) : measured + 8
  const w = Math.max(2, Math.min(measured + 8, maxPx))
  const h = Math.max(4, Math.ceil(size * 1.35 * scale))
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d')
  g.font = fontSpec
  g.fillStyle = colorHex || '#221d30'
  g.textBaseline = 'middle'
  g.fillText(text, 0, h / 2, w)
  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'))
  if (!blob) return null
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: w / scale, height: h / scale }
}

function wrapText(text, font, size, maxWidth) {
  const paragraphs = String(text || '').split(/\r?\n/)
  const out = []
  for (const para of paragraphs) {
    if (!para.trim()) {
      out.push('')
      continue
    }
    const words = para.split(/\s+/)
    let line = ''
    for (const word of words) {
      const candidate = line ? line + ' ' + word : word
      let w = 0
      try {
        w = font.widthOfTextAtSize(candidate, size)
      } catch {
        w = candidate.length * size * 0.56
      }
      if (w <= maxWidth || !line) {
        line = candidate
      } else {
        out.push(line)
        line = word
      }
    }
    if (line) out.push(line)
  }
  return out
}

export async function buildInvoicePdf(data) {
  const lib = await import('pdf-lib')
  const { PDFDocument, StandardFonts, rgb } = lib
  const [W, H] = PAPER[data.paper] || PAPER.a4
  const M = 44
  const contentW = W - M * 2

  const doc = await PDFDocument.create()
  const isReceipt = data.kind === 'receipt'
  const headingLabel = isReceipt ? 'RECEIPT' : 'INVOICE'
  const number = String(data.number || (isReceipt ? 'RCP-1001' : 'INV-1001')).trim()
  doc.setTitle(`${headingLabel} ${number}`)
  doc.setCreator('HueKit Invoice & Receipt Generator')
  doc.setProducer('HueKit')

  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)

  const accentHex = /^#[0-9a-f]{6}$/i.test(data.accent || '') ? data.accent : ACCENTS.Indigo
  const accent = hexToRgb(rgb, accentHex)
  const ink = rgb(0.13, 0.11, 0.19)
  const muted = rgb(0.38, 0.35, 0.46)
  const lineCol = rgb(0.87, 0.85, 0.91)
  const softBg = rgb(0.965, 0.96, 0.985)
  const white = rgb(1, 1, 1)
  const paidGreen = rgb(0.1, 0.46, 0.31)
  const paidBg = rgb(0.9, 0.97, 0.93)

  async function drawTextSafe(page, text, { x, y, size = 10, isBold = false, color = ink, colorHex = '#221d30', align = 'left', maxWidth }) {
    const str = String(text ?? '')
    if (!str) return
    const font = isBold ? bold : regular
    if (canEncode(font, str)) {
      let drawStr = str
      if (maxWidth) {
        while (drawStr.length > 1 && font.widthOfTextAtSize(drawStr, size) > maxWidth) {
          drawStr = drawStr.slice(0, -1)
        }
      }
      const tw = font.widthOfTextAtSize(drawStr, size)
      const dx = align === 'right' ? x - tw : align === 'center' ? x - tw / 2 : x
      page.drawText(drawStr, { x: dx, y, size, font, color })
      return
    }
    const imgInfo = await renderUnicodePng(str, { size, bold: isBold, colorHex, maxWidth })
    if (imgInfo) {
      const embedded = await doc.embedPng(imgInfo.bytes)
      const dx = align === 'right' ? x - imgInfo.width : align === 'center' ? x - imgInfo.width / 2 : x
      page.drawImage(embedded, { x: dx, y: y - size * 0.22, width: imgInfo.width, height: imgInfo.height })
    } else {
      const fallback = str.replace(/₹/g, 'INR ').replace(/[^\x20-\x7e\xa0-\xff]/g, '?')
      const tw = font.widthOfTextAtSize(fallback, size)
      const dx = align === 'right' ? x - tw : align === 'center' ? x - tw / 2 : x
      page.drawText(fallback, { x: dx, y, size, font, color })
    }
  }

  let embeddedLogo = null
  if (data.logo?.bytes && data.logo?.type) {
    try {
      embeddedLogo = data.logo.type === 'image/jpeg'
        ? await doc.embedJpg(data.logo.bytes)
        : await doc.embedPng(data.logo.bytes)
    } catch {
      embeddedLogo = null
    }
  }

  const totals = computeTotals(data)
  const currency = data.currency || 'USD'
  const fmt = n => formatMoney(n, currency)
  const pages = []

  const addPage = (continuation = false) => {
    const p = doc.addPage([W, H])
    pages.push(p)
    p.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: accent })
    if (continuation) {
      p.drawRectangle({ x: M, y: H - 48, width: contentW, height: 1, color: lineCol })
    }
    return p
  }

  let page = addPage(false)
  let y = H - 40

  // Top Header: Business logo + info on left, Document title + meta on right
  let leftY = y
  if (embeddedLogo) {
    const maxW = 130, maxH = 44
    const scale = Math.min(maxW / embeddedLogo.width, maxH / embeddedLogo.height, 1)
    const lw = embeddedLogo.width * scale
    const lh = embeddedLogo.height * scale
    page.drawImage(embeddedLogo, { x: M, y: leftY - lh, width: lw, height: lh })
    leftY -= lh + 10
  }

  const fromName = String(data.fromName || '').trim() || 'Your Business'
  await drawTextSafe(page, fromName, { x: M, y: leftY - 12, size: 14, isBold: true, color: ink, colorHex: '#221d30', maxWidth: 260 })
  leftY -= 26

  const fromLines = [data.fromEmail, data.fromAddress]
    .filter(Boolean)
    .flatMap(s => wrapText(s, regular, 9.5, 250))
  for (const line of fromLines.slice(0, 5)) {
    if (line) {
      await drawTextSafe(page, line, { x: M, y: leftY, size: 9.5, color: muted, colorHex: '#615975', maxWidth: 255 })
    }
    leftY -= 13
  }

  // Right header block
  let rightY = y
  await drawTextSafe(page, headingLabel, { x: W - M, y: rightY - 18, size: 22, isBold: true, color: accent, colorHex: accentHex, align: 'right' })
  rightY -= 32

  if (isReceipt || data.paid) {
    const badgeW = 54, badgeH = 18
    page.drawRectangle({ x: W - M - badgeW, y: rightY - 10, width: badgeW, height: badgeH, color: paidBg, borderColor: paidGreen, borderWidth: 0.75 })
    await drawTextSafe(page, 'PAID', { x: W - M - badgeW / 2, y: rightY - 4.5, size: 9, isBold: true, color: paidGreen, colorHex: '#19754f', align: 'center' })
    rightY -= 22
  }

  const metaRows = [
    [isReceipt ? 'Receipt #' : 'Invoice #', number],
    ['Date', data.issueDate || ''],
    [isReceipt ? 'Payment method' : 'Due date', isReceipt ? (data.paymentMethod || '') : (data.dueDate || '')],
  ].filter(([, v]) => Boolean(String(v).trim()))

  for (const [label, val] of metaRows) {
    await drawTextSafe(page, label + ':', { x: W - M - 104, y: rightY, size: 9, isBold: true, color: muted, colorHex: '#615975', align: 'right' })
    await drawTextSafe(page, val, { x: W - M, y: rightY, size: 9.5, color: ink, colorHex: '#221d30', align: 'right', maxWidth: 100 })
    rightY -= 14
  }

  y = Math.min(leftY, rightY) - 18
  page.drawRectangle({ x: M, y, width: contentW, height: 1, color: lineCol })
  y -= 20

  // Bill To + Amount Summary card
  const billStartY = y
  await drawTextSafe(page, isReceipt ? 'RECEIVED FROM' : 'BILL TO', { x: M, y, size: 8.5, isBold: true, color: accent, colorHex: accentHex })
  let billY = y - 15
  const toName = String(data.toName || '').trim() || 'Client'
  await drawTextSafe(page, toName, { x: M, y: billY, size: 11.5, isBold: true, color: ink, colorHex: '#221d30', maxWidth: 270 })
  billY -= 15
  const toLines = [data.toEmail, data.toAddress]
    .filter(Boolean)
    .flatMap(s => wrapText(s, regular, 9.5, 265))
  for (const line of toLines.slice(0, 5)) {
    if (line) {
      await drawTextSafe(page, line, { x: M, y: billY, size: 9.5, color: muted, colorHex: '#615975', maxWidth: 270 })
    }
    billY -= 13
  }

  const boxW = 188, boxH = 54
  page.drawRectangle({ x: W - M - boxW, y: billStartY - boxH + 10, width: boxW, height: boxH, color: softBg, borderColor: lineCol, borderWidth: 0.8 })
  await drawTextSafe(page, isReceipt || data.paid ? 'AMOUNT PAID' : 'AMOUNT DUE', {
    x: W - M - 14, y: billStartY - 6, size: 8.5, isBold: true, color: muted, colorHex: '#615975', align: 'right',
  })
  await drawTextSafe(page, fmt(totals.total), {
    x: W - M - 14, y: billStartY - 31, size: 17, isBold: true, color: accent, colorHex: accentHex, align: 'right', maxWidth: boxW - 24,
  })

  y = Math.min(billY, billStartY - boxH) - 18

  // Line items table
  const colDescX = M + 10
  const colQtyX = W - M - 168
  const colRateX = W - M - 92
  const colAmtX = W - M - 10
  const descMaxW = colQtyX - colDescX - 36

  const drawTableHeader = async pg => {
    pg.drawRectangle({ x: M, y: y - 22, width: contentW, height: 24, color: accent })
    const hy = y - 14
    await drawTextSafe(pg, 'DESCRIPTION', { x: colDescX, y: hy, size: 8.5, isBold: true, color: white, colorHex: '#ffffff' })
    await drawTextSafe(pg, 'QTY', { x: colQtyX, y: hy, size: 8.5, isBold: true, color: white, colorHex: '#ffffff', align: 'right' })
    await drawTextSafe(pg, 'RATE', { x: colRateX, y: hy, size: 8.5, isBold: true, color: white, colorHex: '#ffffff', align: 'right' })
    await drawTextSafe(pg, 'AMOUNT', { x: colAmtX, y: hy, size: 8.5, isBold: true, color: white, colorHex: '#ffffff', align: 'right' })
    y -= 24
  }

  await drawTableHeader(page)

  const rows = totals.items.length ? totals.items : [{ description: 'Item', qty: 1, rate: 0, amount: 0 }]
  for (let i = 0; i < rows.length; i++) {
    const item = rows[i]
    const descLines = wrapText(item.description || 'Line item', regular, 9.5, descMaxW)
    const rowH = Math.max(24, descLines.length * 13 + 12)

    if (y - rowH < 72) {
      page = addPage(true)
      y = H - 64
      await drawTextSafe(page, `${headingLabel} ${number} (continued)`, { x: M, y: H - 38, size: 9, isBold: true, color: muted, colorHex: '#615975' })
      await drawTableHeader(page)
    }

    if (i % 2 === 1) {
      page.drawRectangle({ x: M, y: y - rowH, width: contentW, height: rowH, color: softBg })
    }
    page.drawRectangle({ x: M, y: y - rowH, width: contentW, height: 0.6, color: lineCol })

    let lineY = y - 15
    for (const line of descLines) {
      await drawTextSafe(page, line, { x: colDescX, y: lineY, size: 9.5, color: ink, colorHex: '#221d30', maxWidth: descMaxW })
      lineY -= 13
    }
    const qtyStr = Number.isInteger(item.qty) ? String(item.qty) : String(round2(item.qty))
    await drawTextSafe(page, qtyStr, { x: colQtyX, y: y - 15, size: 9.5, color: muted, colorHex: '#615975', align: 'right' })
    await drawTextSafe(page, fmt(item.rate), { x: colRateX, y: y - 15, size: 9.5, color: muted, colorHex: '#615975', align: 'right' })
    await drawTextSafe(page, fmt(item.amount), { x: colAmtX, y: y - 15, size: 9.5, isBold: true, color: ink, colorHex: '#221d30', align: 'right' })
    y -= rowH
  }

  // Ensure space for totals + notes + optional QR
  const hasQr = Boolean(String(data.qrValue || '').trim())
  const neededBottom = hasQr ? 175 : 135
  if (y - neededBottom < 48) {
    page = addPage(true)
    await drawTextSafe(page, `${headingLabel} ${number} (continued)`, { x: M, y: H - 38, size: 9, isBold: true, color: muted, colorHex: '#615975' })
    y = H - 68
  }

  y -= 16
  const summaryStartY = y

  // Right column: totals
  const totLabelX = W - M - 110
  const totValX = W - M - 10
  let totY = summaryStartY

  const summaryRows = [['Subtotal', fmt(totals.subtotal)]]
  if (totals.discountAmount > 0) {
    const label = data.discountType === 'fixed' ? 'Discount' : `Discount (${data.discount}%)`
    summaryRows.push([label, '-' + fmt(totals.discountAmount)])
  }
  if (totals.taxRate > 0) {
    summaryRows.push([`Tax / VAT (${totals.taxRate}%)`, fmt(totals.taxAmount)])
  }
  if (totals.shipping > 0) {
    summaryRows.push(['Shipping / Fee', fmt(totals.shipping)])
  }

  for (const [label, val] of summaryRows) {
    await drawTextSafe(page, label, { x: totLabelX, y: totY, size: 9.5, color: muted, colorHex: '#615975', align: 'right' })
    await drawTextSafe(page, val, { x: totValX, y: totY, size: 9.5, color: ink, colorHex: '#221d30', align: 'right' })
    totY -= 16
  }

  totY -= 6
  const totalBarW = 216
  page.drawRectangle({ x: W - M - totalBarW, y: totY - 10, width: totalBarW, height: 28, color: accent })
  await drawTextSafe(page, isReceipt || data.paid ? 'TOTAL PAID' : 'TOTAL DUE', {
    x: W - M - totalBarW + 12, y: totY, size: 10, isBold: true, color: white, colorHex: '#ffffff',
  })
  await drawTextSafe(page, fmt(totals.total), {
    x: totValX, y: totY, size: 11.5, isBold: true, color: white, colorHex: '#ffffff', align: 'right', maxWidth: 115,
  })

  // Left column: notes + optional vector QR code
  let noteY = summaryStartY
  const notesText = String(data.notes || '').trim()
  if (notesText) {
    await drawTextSafe(page, 'NOTES & PAYMENT DETAILS', { x: M, y: noteY, size: 8.5, isBold: true, color: accent, colorHex: accentHex })
    noteY -= 14
    const noteLines = wrapText(notesText, regular, 9, contentW - totalBarW - 24)
    for (const line of noteLines.slice(0, 7)) {
      if (line) {
        await drawTextSafe(page, line, { x: M, y: noteY, size: 9, color: muted, colorHex: '#615975', maxWidth: contentW - totalBarW - 24 })
      }
      noteY -= 12.5
    }
  }

  if (hasQr) {
    try {
      const qrOut = render(matrix(String(data.qrValue).trim(), 'M'), '#15151a')
      const qrSize = 72
      const qrTop = Math.min(noteY - 6, summaryStartY - 8)
      const qrY = Math.max(46, qrTop - qrSize)
      const side = qrOut.size / qrOut.scale
      const path = qrOut.lines.map(([mx, my, mw]) => `M${mx} ${my}h${mw}v1h-${mw}z`).join('')
      page.drawRectangle({ x: M, y: qrY, width: qrSize, height: qrSize, color: white, borderColor: lineCol, borderWidth: 0.6 })
      page.drawSvgPath(path, { x: M, y: qrY + qrSize, scale: qrSize / side, color: ink, borderWidth: 0 })
      const qrCaption = String(data.qrLabel || 'Scan to pay').trim()
      await drawTextSafe(page, qrCaption, { x: M + qrSize + 10, y: qrY + qrSize - 16, size: 9, isBold: true, color: ink, colorHex: '#221d30', maxWidth: 170 })
      const qrSub = String(data.qrValue).trim().slice(0, 46)
      await drawTextSafe(page, qrSub, { x: M + qrSize + 10, y: qrY + qrSize - 30, size: 8, color: muted, colorHex: '#615975', maxWidth: 175 })
    } catch {
      // Ignore invalid/oversized QR payload gracefully
    }
  }

  // Page footer with page numbers
  for (let idx = 0; idx < pages.length; idx++) {
    const pg = pages[idx]
    await drawTextSafe(pg, `Page ${idx + 1} of ${pages.length}`, {
      x: W - M, y: 22, size: 8, color: muted, colorHex: '#615975', align: 'right',
    })
  }

  const safeNum = (number || 'document').replace(/[\x00-\x1f<>:"/\\|?*\s]+/g, '-').slice(0, 60)
  const fileName = `${isReceipt ? 'receipt' : 'invoice'}-${safeNum}.pdf`
  return new File([await doc.save()], fileName, { type: 'application/pdf' })
}
