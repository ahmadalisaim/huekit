// Desktop-only: hand a completed invoice to a user-confirmed native Save As dialog.
// The renderer cannot provide a path. The current top-level invoice route is checked again by Rust.
export function installInvoiceSave() {
  Object.defineProperty(window,'__huekitSaveInvoicePdf',{value:async(event,generate)=>{
    if (!event?.isTrusted || event.currentTarget!==document.getElementById('download-pdf') ||
      window.parent===window || parent.location.origin!==location.origin || parent.location.hash!=='#/tools/invoice-generator' ||
      parent.document.querySelector('.hk-pane-host iframe')?.contentWindow!==window) throw Error('Use Download PDF in the current invoice workspace.');
    const file=await generate();
    if (file.type!=='application/pdf' || file.size>32*1024*1024) throw Error('The PDF must be 32 MiB or smaller.');
    const stem=file.name.slice(0,-4).replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,85);
    return parent.__TAURI_INTERNALS__.invoke('save_invoice_pdf',new Uint8Array(await file.arrayBuffer()),{headers:{'x-huekit-invoice-name':stem+'.pdf'}});
  }});
}
