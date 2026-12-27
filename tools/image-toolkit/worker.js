// OffscreenCanvas worker for non-blocking parallel image resize, crop & format conversion.
import { geometry, inspect, maxPixels } from './engine.js'

function checkQuality(n) {
  if (!Number.isInteger(n) || n < 1 || n > 100) throw Error('Quality must be from 1 to 100.')
  return n / 100
}

self.onmessage = async ({ data: { id, file, settings, providedType } }) => {
  let bmp = null
  let canvas = null
  try {
    const type = providedType || (await inspect(file))
    const format = settings.format === 'original' ? type : settings.format
    if (!['image/jpeg', 'image/webp', 'image/png'].includes(format)) {
      throw Error('Unsupported output format.')
    }
    bmp = await createImageBitmap(file)
    const w = bmp.width
    const h = bmp.height
    if (w * h > maxPixels || Math.max(w, h) > 16000) {
      throw Error('Original exceeds the 32 MP or 16,000 px limit.')
    }
    const { x, y, sw, sh, width, height } = geometry(w, h, settings)
    canvas = new OffscreenCanvas(width, height)
    const g = canvas.getContext('2d', { alpha: format !== 'image/jpeg' })
    if (!g) throw Error('Image processing is unavailable.')
    if (format === 'image/jpeg') {
      g.fillStyle = '#ffffff'
      g.fillRect(0, 0, width, height)
    }
    g.imageSmoothingQuality = 'high'
    g.drawImage(bmp, x, y, sw, sh, 0, 0, width, height)
    const blob = await canvas.convertToBlob({ type: format, quality: checkQuality(settings.quality) })
    if (!blob || blob.type !== format) {
      throw Error('This browser cannot export this format. Choose PNG or JPG.')
    }
    self.postMessage({ id, blob, width, height })
  } catch (e) {
    self.postMessage({ id, error: e?.message || 'Cannot process this image.' })
  } finally {
    bmp?.close()
    if (canvas) {
      canvas.width = 1
      canvas.height = 1
    }
  }
}
