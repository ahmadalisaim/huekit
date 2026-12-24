import { spawnSync } from 'node:child_process'
const home = new URL(process.env.HUEKIT_TEST_URL || 'http://127.0.0.1:5173/')
if (!home.pathname.endsWith('/')) home.pathname += '/'
const editor = new URL('tools/hue-pdf/', home)
for (const [script, url] of [['hub', home], ['split-pdf', new URL('tools/split-pdf/',home)], ['image-toolkit', home], ['background-remover',home], ['qr-code-generator',home], ['protect-pdf',home], ['document-scanner', home], ['scanner-camera', home], ['scanner-quick', home], ['scanner-review', home], ['scanner-enhance-export', home], ['scanner-ocr-export', home], ['scanner-quality', home], ['reduce-pdf-size', home], ['pdf-editor', home], ['pdf-workspace', home], ['pdf-scroll', home], ['native-text-browser', home], ['native-fonts', home], ['pdf-converter', home], ['word-layout', home], ['merge-pdf-images', home], ['merge-page-view', home], ['export', editor], ['fullscreen', editor], ['print', editor]]) {
  const result = spawnSync(process.execPath, ['tests/' + script + '.mjs', url.href], { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
