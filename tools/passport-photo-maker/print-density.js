// Canvas encodes at 96 DPI by default. Write the actual print density without
// touching image pixels or recompressing. All inputs are freshly encoded canvases.
export async function withPrintDensity(blob, dpi = 300) {
  const b = new Uint8Array(await blob.arrayBuffer())
  if (blob.type === 'image/jpeg') {
    // JFIF density is in dots per inch when the units byte is 1.
    if (b[0] !== 0xff || b[1] !== 0xd8) throw Error('Invalid JPEG output.')
    let i = 2
    while (i + 15 < b.length && b[i] === 0xff && b[i + 1] >= 0xe0 && b[i + 1] <= 0xef) {
      const length = b[i + 2] * 256 + b[i + 3]
      if (length < 2) break
      if (b[i + 1] === 0xe0 && length >= 16 &&
          String.fromCharCode(...b.subarray(i + 4, i + 9)) === 'JFIF\0') {
        b[i + 11] = 1
        const v = new DataView(b.buffer)
        v.setUint16(i + 12, dpi)
        v.setUint16(i + 14, dpi)
        return new Blob([b], { type: blob.type })
      }
      i += 2 + length
    }
    const jfif = Uint8Array.of(0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0)
    return new Blob([b.subarray(0, 2), jfif, b.subarray(2)], { type: blob.type })
  }
  if (blob.type !== 'image/png') throw Error('Unsupported print image format.')
  const chunk = new Uint8Array(21)
  const d = new DataView(chunk.buffer)
  d.setUint32(0, 9)
  chunk.set([112, 72, 89, 115], 4) // pHYs
  const ppm = Math.round(dpi / 0.0254)
  d.setUint32(8, ppm)
  d.setUint32(12, ppm)
  chunk[16] = 1
  let crc = 0xffffffff
  for (const byte of chunk.subarray(4, 17)) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  d.setUint32(17, (crc ^ 0xffffffff) >>> 0)
  const view = new DataView(b.buffer)
  const parts = [b.subarray(0, 8)]
  let i = 8, inserted = false
  while (i + 12 <= b.length) {
    const length = view.getUint32(i)
    const end = i + length + 12
    if (end > b.length) throw Error('Invalid PNG output.')
    const type = String.fromCharCode(...b.subarray(i + 4, i + 8))
    if (type !== 'pHYs') parts.push(b.subarray(i, end))
    if (type === 'IHDR') { parts.push(chunk); inserted = true }
    i = end
  }
  if (!inserted || i !== b.length) throw Error('Invalid PNG output.')
  return new Blob(parts, { type: blob.type })
}
