import { converterResources } from './tools/pdf-converter/resources.js'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

const entry = path => fileURLToPath(new URL(path, import.meta.url))
export default defineConfig({
  base: './',
  plugins: [converterResources],
  build: {
    rolldownOptions: {
      input: {
        pdfConverter: entry('./tools/pdf-converter/index.html'),
        hub: entry('./index.html'),
        reducePdfSize: entry('./tools/reduce-pdf-size/index.html'),
        documentScanner: entry('./tools/document-scanner/index.html'),
        pdfEditor: entry('./tools/pdf-editor/index.html'),
        mergePdfImages: entry('./tools/merge-pdf-images/index.html'),
        huePdf: entry('./tools/hue-pdf/index.html'),
      },
    },
  },
})
