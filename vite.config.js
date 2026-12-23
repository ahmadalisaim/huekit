import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

const entry = path => fileURLToPath(new URL(path, import.meta.url))
export default defineConfig({
  base: './',
  build: {
    rolldownOptions: {
      input: {
        hub: entry('./index.html'),
        reducePdfSize: entry('./tools/reduce-pdf-size/index.html'),
        documentScanner: entry('./tools/document-scanner/index.html'),
        pdfEditor: entry('./tools/pdf-editor/index.html'),
        huePdf: entry('./tools/hue-pdf/index.html'),
      },
    },
  },
})
