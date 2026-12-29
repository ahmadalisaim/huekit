// Local PDF inspection and decryption using the bundled QPDF WASM engine.
// Passwords and document bytes never leave this worker or device.
const LIMIT = 30_000_000
const INVALID = 'This file could not be read as a valid PDF. No copy was created.'
const WRONG_PASS = 'Incorrect password. Check the password and try again.'
const NOT_LOCKED = 'This PDF is not password-protected. You can already open it without a password.'

function hasPdfHeader(bytes) {
  if (bytes.length < 5) return false
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024))
  return head.includes('%PDF-')
}

self.onmessage = async ({ data }) => {
  const { action, file, password = '', engine } = data || {}
  try {
    if (!file?.size || file.size > LIMIT || new URL(engine).origin !== self.location.origin) {
      throw Error(INVALID)
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (!hasPdfHeader(bytes)) {
      self.postMessage({ action, error: INVALID })
      return
    }
    const { inspect, decrypt, run } = await import(/* @vite-ignore */ engine)

    if (action === 'inspect') {
      const info = await inspect(bytes)
      self.postMessage({
        action,
        encrypted: Boolean(info.encrypted),
        needsPassword: Boolean(info.needsPassword),
        pageCount: info.pageCount ?? null,
      })
      return
    }

    if (action === 'decrypt') {
      if (
        typeof password !== 'string' || password.length === 0 ||
        /[\x00-\x1f\x7f]/.test(password) ||
        new TextEncoder().encode(password).length > 127
      ) {
        self.postMessage({ action, error: 'Unsupported password characters or length.' })
        return
      }
      const probe = await run(['--is-encrypted', 'input.pdf'], { 'input.pdf': bytes })
      if (probe.exitCode !== 0) {
        self.postMessage({ action, error: NOT_LOCKED })
        return
      }
      // Opening permission is not permission to remove printing/editing limits.
      // Use QPDF's authenticated role and capability metadata, not client hints.
      const meta = await run(['--json=2', '--json-key=encrypt', '--password=' + password, 'input.pdf'], { 'input.pdf': bytes })
      if (meta.exitCode !== 0) {
        self.postMessage({ action, error: /invalid password/i.test(meta.stderr) ? WRONG_PASS : INVALID })
        return
      }
      const auth = JSON.parse(meta.stdout).encrypt
      const caps = auth?.capabilities
      const known = ['accessibility','extract','modify','modifyannotations','modifyassembly','modifyforms','modifyother','printhigh','printlow']
      const unrestricted = caps && known.every(k => caps[k] === true) && Object.values(caps).every(v => v === true)
      if (auth?.encrypted !== true || (auth.ownerpasswordmatched !== true && !(auth.userpasswordmatched === true && unrestricted))) {
        self.postMessage({ action, error: 'The owner password is required to remove PDF permissions. No copy was created.' })
        return
      }
      const result = await decrypt(bytes, password)
      if (result.warnings.length || !result.bytes?.length) throw Error(INVALID)
      const check = await run(['--is-encrypted', 'input.pdf'], { 'input.pdf': result.bytes })
      if (check.exitCode !== 2) throw Error('Could not remove encryption from this PDF.')
      self.postMessage({ action, output: result.bytes.buffer }, [result.bytes.buffer])
      return
    }

    throw Error(INVALID)
  } catch (err) {
    if (err?.code === 'WRONG_PASSWORD' || /invalid password|incorrect password/i.test(err?.message || '')) {
      self.postMessage({ action, error: WRONG_PASS })
      return
    }
    self.postMessage({ action, error: INVALID })
  }
}
