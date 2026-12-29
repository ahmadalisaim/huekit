// Builds an exact 1:1 physical-scale printable passport photo sheet PDF using lazy-loaded pdf-lib.
import { computeSheetGrid, SHEETS } from './presets.js'

export async function buildPhotoSheetPdf({ imageBytes, mimeType = 'image/jpeg', photoMmW, photoMmH, sheetId = '4x6', cutGuides = true, label = '' }) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const grid = computeSheetGrid(photoMmW, photoMmH, sheetId)
  const doc = await PDFDocument.create()
  doc.setTitle(`HueKit ID Photo Sheet (${photoMmW} x ${photoMmH} mm)`)
  doc.setCreator('HueKit Passport & ID Photo Maker')
  doc.setProducer('HueKit')

  const page = doc.addPage([grid.sheetW, grid.sheetH])
  const embedded = mimeType === 'image/png'
    ? await doc.embedPng(imageBytes)
    : await doc.embedJpg(imageBytes)

  const guideCol = rgb(0.55, 0.54, 0.6)
  const cropLen = 5
  const cropOffset = 1.5

  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const x = grid.startX + c * (grid.photoW + grid.gap)
      const yTop = grid.startYTop - r * (grid.photoH + grid.gap)
      const y = yTop - grid.photoH
      page.drawImage(embedded, { x, y, width: grid.photoW, height: grid.photoH })

      if (cutGuides) {
        // Subtle hairline border + outer corner crop ticks for clean trimming
        page.drawRectangle({
          x,
          y,
          width: grid.photoW,
          height: grid.photoH,
          borderColor: rgb(0.82, 0.81, 0.86),
          borderWidth: 0.4,
        })
        const corners = [
          [[x - cropOffset - cropLen, y, x - cropOffset, y], [x, y - cropOffset - cropLen, x, y - cropOffset]],
          [[x + grid.photoW + cropOffset, y, x + grid.photoW + cropOffset + cropLen, y], [x + grid.photoW, y - cropOffset - cropLen, x + grid.photoW, y - cropOffset]],
          [[x - cropOffset - cropLen, yTop, x - cropOffset, yTop], [x, yTop + cropOffset, x, yTop + cropOffset + cropLen]],
          [[x + grid.photoW + cropOffset, yTop, x + grid.photoW + cropOffset + cropLen, yTop], [x + grid.photoW, yTop + cropOffset, x + grid.photoW, yTop + cropOffset + cropLen]],
        ]
        for (const pair of corners) {
          for (const [x1, y1, x2, y2] of pair) {
            page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, color: guideCol, thickness: 0.5 })
          }
        }
      }
    }
  }

  if (grid.footerReserve > 0) {
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const sheetName = (SHEETS[sheetId] || SHEETS['4x6']).id.toUpperCase()
    const dimText = `${Number(photoMmW).toFixed(photoMmW % 1 ? 1 : 0)} x ${Number(photoMmH).toFixed(photoMmH % 1 ? 1 : 0)} mm`
    const footer = `${label ? label + ' - ' : ''}${dimText} (${grid.count} photos on ${sheetName}) - Print at 100% (Actual Size)`
    const size = 7
    const tw = font.widthOfTextAtSize(footer, size)
    page.drawText(footer, {
      x: Math.max(8, (grid.sheetW - tw) / 2),
      y: 5,
      size,
      font,
      color: rgb(0.42, 0.4, 0.48),
    })
  }

  const safeDim = `${Math.round(photoMmW)}x${Math.round(photoMmH)}mm-${sheetId}`
  return {
    file: new File([await doc.save()], `huekit-id-sheet-${safeDim}.pdf`, { type: 'application/pdf' }),
    count: grid.count,
    cols: grid.cols,
    rows: grid.rows,
  }
}
