// Persistent ONNX Runtime worker: compiles WASM and u2netp.onnx once per page session,
// then reuses the warm InferenceSession for subsequent photos.
let cachedBase = null
let cachedOrt = null
let sessionPromise = null

async function getSession(base, progress) {
  if (sessionPromise && cachedBase === base) return sessionPromise
  cachedBase = base
  progress('Loading the local cutout engine…')
  sessionPromise = (async () => {
    const ort = await import(/* @vite-ignore */ base + 'ort.wasm.min.mjs')
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, self.navigator?.hardwareConcurrency || 1)) : 1
    ort.env.wasm.proxy = false
    ort.env.wasm.wasmPaths = base
    cachedOrt = ort
    return ort.InferenceSession.create(base + 'u2netp.onnx', {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    })
  })().catch(err => {
    sessionPromise = null
    cachedBase = null
    throw err
  })
  return sessionPromise
}

self.onmessage = async ({ data: { base, rgba, jobId } }) => {
  try {
    const progress = message => self.postMessage({ message, jobId })
    const session = await getSession(base, progress)
    progress('Finding the main subject…')
    const n = 320 * 320
    const input = new Float32Array(n * 3)
    const mean = [0.485, 0.456, 0.406]
    const std = [0.229, 0.224, 0.225]
    let max = 1
    for (let i = 0; i < rgba.length; i += 4) max = Math.max(max, rgba[i], rgba[i + 1], rgba[i + 2])
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) input[c * n + i] = (rgba[4 * i + c] / max - mean[c]) / std[c]
    }
    const name = session.outputNames[0]
    const outputs = await session.run({ [session.inputNames[0]]: new cachedOrt.Tensor('float32', input, [1, 3, 320, 320]) }, [name])
    const raw = outputs[name].data
    let min = Infinity, hi = -Infinity
    for (const x of raw) {
      if (x < min) min = x
      if (x > hi) hi = x
    }
    if (!(hi - min > 0.01)) throw Error('No distinct subject found. Try a photo with clearer separation.')
    const mask = new Uint8ClampedArray(n)
    const span = hi - min
    for (let i = 0; i < n; i++) mask[i] = (255 * (raw[i] - min)) / span
    self.postMessage({ mask, jobId }, [mask.buffer])
  } catch (e) {
    self.postMessage({ error: e?.message || String(e), jobId })
  }
}