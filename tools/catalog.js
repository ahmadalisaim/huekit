export const tools = Object.freeze([
  { title: 'Batch Workspace', summary: 'Process a queue of PDFs and images locally, then save individual results or one ZIP.', category: 'Utilities', icon: 'Batch', path: './tools/batch-workspace/', keywords: ['queue','batch','zip','multiple','jobs','files'], badges: ['Batch', 'ZIP'] },

  {
    title: 'HuePDF',
    summary: 'Replace PDF colors on selected pages or across the entire document.',
    category: 'PDF',
    icon: 'PDF',
    path: './tools/hue-pdf/',
    keywords: ['color', 'colour', 'recolor', 'editor', 'print', 'change', 'document'],
    badges: ['Page-scoped', 'Print'],
  },
  { title: 'PDF Editor', summary: 'Edit supported original text, add notes and sign a PDF.', category: 'PDF', icon: 'Edit', path: './tools/pdf-editor/', keywords: ['sign', 'markup', 'annotation', 'draw', 'document'], badges: ['Edit text', 'Sign', 'Forms'] },
  { title: 'Document Scanner', summary: 'Scan paper with your camera, straighten pages and save a multipage PDF.', category: 'PDF', icon: 'Scan', path: './tools/document-scanner/', keywords: ['camera', 'photos', 'images', 'scan', 'crop', 'document', 'pdf'], badges: ['Camera', 'OCR'] },

  { title: 'PDF Converter', summary: 'Turn PDF pages into Word, Excel, PowerPoint, text or pictures on your device.', category: 'PDF', icon: 'To', path: './tools/pdf-converter/', keywords: ['convert','jpg','jpeg','png','txt','xlsx','docx','pptx','spreadsheet','slides','images'], badges: ['Batch', 'OCR', 'ZIP'] },
  { title: 'Reduce PDF Size', summary: 'Make a smaller copy of a PDF for sharing, without uploading it.', category: 'PDF', icon: 'Size', path: './tools/reduce-pdf-size/', keywords: ['compress', 'compressor', 'shrink', 'size', 'email', 'smaller', 'optimize'], badges: ['Lossless option'] },
  { title: 'Merge PDF & Images', summary: 'Combine PDFs and photos into one document, in your order.', category: 'PDF', icon: 'Join', path: './tools/merge-pdf-images/', keywords: ['merge', 'combine', 'join', 'jpg', 'png', 'webp', 'images', 'photos'], badges: ['Multi-file', 'Reorder'] },
  {"title":"Split PDF","summary":"Extract selected pages or split a document into separate PDFs.","category":"PDF","icon":"Split","path":"./tools/split-pdf/","keywords":["extract","range","pages","divide","separate"],"badges":["Every N","ZIP"]},
  {"title":"Image Toolkit","summary":"Resize, crop, compress and convert a batch of images.","category":"Images","icon":"Img","path":"./tools/image-toolkit/","keywords":["jpg","jpeg","png","webp","image","convert","resize","crop","batch"],"badges":["Batch","ZIP"]},
  {"title":"Remove Background","summary":"Cut out the subject of a photo and save a transparent image.","category":"Images","icon":"Cut","path":"./tools/background-remover/","keywords":["background","erase","cutout","transparent","segmentation","remove","photo"],"badges":["On-device AI","PNG"]},
  {"title":"QR Code Generator","summary":"Make a scannable code for a link, text, contact or Wi-Fi network.","category":"Utilities","icon":"QR","path":"./tools/qr-code-generator/","keywords":["qr","code","generate","url","wifi","contact","vcard","pdf","print","sticker","stamp"],"badges":["SVG / PNG","PDF sheet","Copy"]},
  {"title":"Password Protect PDF","summary":"Require a password to open a new copy of your PDF.","category":"PDF","icon":"Lock","path":"./tools/protect-pdf/","keywords":["protect","secure","encrypt","lock","password"],"badges":["AES-256"]},
  {"title":"Unlock PDF","summary":"Remove a known password. Restricted PDFs require their owner password.","category":"PDF","icon":"Open","path":"./tools/unlock-pdf/","keywords":["unlock","decrypt","remove","password","unprotect","restrictions","pdf"],"badges":["Remove password","Handoff"]},
  {"title":"Passport & ID Photo Maker","summary":"Crop to official ID sizes, replace the background with AI, and export a 1:1 print sheet.","category":"Images","icon":"ID","path":"./tools/passport-photo-maker/","keywords":["passport","id","visa","photo","headshot","biometric","35x45","2x2","print","sheet"],"badges":["On-device AI","Print sheet"]},
  {"title":"Invoice & Receipt Generator","summary":"Build printable PDF invoices and receipts with tax, logo, and payment QR code.","category":"Utilities","icon":"Inv","path":"./tools/invoice-generator/","keywords":["invoice","receipt","billing","quote","tax","vat","pdf","freelance","payment","qr"],"badges":["PDF","Payment QR"]},
])
