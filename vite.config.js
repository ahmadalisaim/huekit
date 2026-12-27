import { converterResources } from './tools/pdf-converter/resources.js'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

const entry = path => fileURLToPath(new URL(path, import.meta.url))
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  plugins: [converterResources,{name:'tool-visits',transformIndexHtml:{order:'pre',handler(html,ctx){return /^\/tools\/[a-z0-9-]+\/index\.html$/.test(ctx.path)?html.replace('</head>','<script type="module" src="/tools/visit.js"></script></head>'):html}}}],
  build: {
    rolldownOptions: {
      input: {
        batchWorkspace: entry('./tools/batch-workspace/index.html'),
        pdfConverter: entry('./tools/pdf-converter/index.html'),
        'split-pdf': entry('./tools/split-pdf/index.html'),
        'image-toolkit': entry('./tools/image-toolkit/index.html'),
        'background-remover': entry('./tools/background-remover/index.html'),
        'qr-code-generator': entry('./tools/qr-code-generator/index.html'),
        'protect-pdf': entry('./tools/protect-pdf/index.html'),
        hub: entry('./index.html'),
        reducePdfSize: entry('./tools/reduce-pdf-size/index.html'),
        documentScanner: entry('./tools/document-scanner/index.html'),
        pdfEditor: entry('./tools/pdf-editor/index.html'),
        mergePdfImages: entry('./tools/merge-pdf-images/index.html'),
        huePdf: entry('./tools/hue-pdf/index.html'),
        unlockPdf: entry('./tools/unlock-pdf/index.html'),
        invoiceGenerator: entry('./tools/invoice-generator/index.html'),
        passportPhotoMaker: entry('./tools/passport-photo-maker/index.html'),
      },
    },
  },
})
