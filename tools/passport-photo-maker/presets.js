// Standard biometric passport & ID photo specifications and exact 1:1 print-sheet grid math.
export const PRESETS = Object.freeze({
  eu: {
    id: 'eu',
    label: 'EU / Schengen / UK / Australia (35 × 45 mm)',
    wMm: 35,
    hMm: 45,
    headRatio: 0.74,
    eyeFromTop: 0.39,
    note: 'Head height 32–36 mm (70–80%), plain light background.',
  },
  us: {
    id: 'us',
    label: 'United States / India (2 × 2 in · 51 × 51 mm)',
    wMm: 50.8,
    hMm: 50.8,
    headRatio: 0.62,
    eyeFromTop: 0.42,
    note: 'Head height 25–35 mm (50–69%), plain white or off-white background.',
  },
  ca: {
    id: 'ca',
    label: 'Canada Passport (50 × 70 mm)',
    wMm: 50,
    hMm: 70,
    headRatio: 0.49,
    eyeFromTop: 0.40,
    note: 'Head height 31–36 mm, plain white or light-colored background.',
  },
  cn: {
    id: 'cn',
    label: 'China Passport / Visa (33 × 48 mm)',
    wMm: 33,
    hMm: 48,
    headRatio: 0.65,
    eyeFromTop: 0.38,
    note: 'Head height 28–33 mm, plain white background.',
  },
  jp: {
    id: 'jp',
    label: 'Japan Passport / ID (35 × 45 mm)',
    wMm: 35,
    hMm: 45,
    headRatio: 0.74,
    eyeFromTop: 0.39,
    note: 'Head height 32–36 mm, plain light background.',
  },
  sg: {
    id: 'sg',
    label: 'Singapore ICA Passport / IC (35 × 45 mm)',
    wMm: 35,
    hMm: 45,
    headRatio: 0.72,
    eyeFromTop: 0.39,
    note: 'Head height 25–35 mm, plain matte white background.',
  },
  br: {
    id: 'br',
    label: 'Brazil Passport / Visa (50 × 70 mm)',
    wMm: 50,
    hMm: 70,
    headRatio: 0.56,
    eyeFromTop: 0.40,
    note: 'Head height 31–36 mm, plain white background.',
  },
  custom: {
    id: 'custom',
    label: 'Custom size (mm)',
    wMm: 35,
    hMm: 45,
    headRatio: 0.72,
    eyeFromTop: 0.40,
    note: 'Custom physical size rendered at 300 DPI.',
  },
})

export const SHEETS = Object.freeze({
  '4x6': { id: '4x6', label: '4 × 6 in (10 × 15 cm)', wPt: 288, hPt: 432, marginPt: 8, gapMm: 2, footerPt: 10 },
  a4: { id: 'a4', label: 'A4 (210 × 297 mm)', wPt: 595.28, hPt: 841.89, marginPt: 24, gapMm: 3, footerPt: 16 },
  letter: { id: 'letter', label: 'US Letter (8.5 × 11 in)', wPt: 612, hPt: 792, marginPt: 24, gapMm: 3, footerPt: 16 },
})

export const BG_COLORS = Object.freeze([
  { id: '#ffffff', label: 'Pure White', hex: '#ffffff' },
  { id: '#f4f4f6', label: 'Off-White', hex: '#f4f4f6' },
  { id: '#e6e8ec', label: 'Light Gray', hex: '#e6e8ec' },
  { id: '#d8eaf8', label: 'Light Blue', hex: '#d8eaf8' },
])

export const mmToPx = (mm, dpi = 300) => Math.max(100, Math.round((Number(mm) * dpi) / 25.4))
export const mmToPt = mm => (Number(mm) * 72) / 25.4

/**
 * Computes the optimal 1:1 physical print grid on the chosen paper size,
 * checking portrait vs landscape orientation (and borderless 4x6 packing for exact 2x2 in squares).
 */
export function computeSheetGrid(photoMmW, photoMmH, sheetId = '4x6', gapMm) {
  const spec = SHEETS[sheetId] || SHEETS['4x6']
  const photoW = mmToPt(photoMmW)
  const photoH = mmToPt(photoMmH)
  const gap = mmToPt(gapMm ?? spec.gapMm)

  const fit = (W, H, margin, g, footerReserve) => {
    const availW = W - margin * 2
    const availH = H - margin * 2 - footerReserve
    const cols = Math.max(0, Math.floor((availW + g + 0.01) / (photoW + g)))
    const rows = Math.max(0, Math.floor((availH + g + 0.01) / (photoH + g)))
    const count = cols * rows
    const gridW = cols * photoW + Math.max(0, cols - 1) * g
    const gridH = rows * photoH + Math.max(0, rows - 1) * g
    return {
      sheetW: W,
      sheetH: H,
      cols,
      rows,
      count,
      photoW,
      photoH,
      gap: g,
      footerReserve,
      startX: (W - gridW) / 2,
      startYTop: H - margin - (availH - gridH) / 2,
    }
  }

  const candidates = [
    fit(spec.wPt, spec.hPt, spec.marginPt, gap, spec.footerPt),
    fit(spec.hPt, spec.wPt, spec.marginPt, gap, spec.footerPt),
  ]
  // Exact-fit kiosk photos like US 2x2 in on 4x6 in paper pack cleanly edge-to-edge (6 per sheet)
  if (spec.id === '4x6') {
    const maxMarginCount = Math.max(...candidates.map(c => c.count))
    const borderless = [
      fit(spec.wPt, spec.hPt, 0, 0, 0),
      fit(spec.hPt, spec.wPt, 0, 0, 0),
    ]
    const bestBorderless = borderless.reduce((a, b) => (b.count > a.count ? b : a))
    if (bestBorderless.count > maxMarginCount && maxMarginCount < 4) {
      candidates.push(bestBorderless)
    }
  }

  const best = candidates.reduce((a, b) => (b.count > a.count ? b : a))
  if (best.count === 0) {
    throw Error('Photo size is too large for the selected paper sheet.')
  }
  return best
}
