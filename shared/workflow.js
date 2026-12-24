// A document handoff exists only for a deliberate user action and only in memory.
// Receiver limits match the individual tools' own input limits. No network/storage transport.
export const scanTargets = Object.freeze({
  'pdf-editor': { label: 'PDF Editor', limit: 100 * 1024 * 1024 },
  'merge-pdf-images': { label: 'Merge PDF & Images', limit: 100e6 },
  'reduce-pdf-size': { label: 'Reduce PDF Size', limit: 60e6 },
  'protect-pdf': { label: 'Protect PDF', limit: 30e6 }
})
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key)
const insideDesktop = () => window !== parent && new URLSearchParams(location.search).get('desktop-pane') === '1'
const rootPath = () => new URL('../../', document.baseURI).pathname
const sameParent = () => {
  try {
    if (parent === window || parent.location.origin !== location.origin) return false
    const base = rootPath(), src = parent.location.pathname
    return insideDesktop() ? src === base || src === base + 'index.html'
      : src === base + 'tools/document-scanner/' || src === base + 'tools/document-scanner/index.html'
  } catch { return false }
}

// Fresh receivers only: never replace an open document or an existing file queue.
export function registerWorkflowReceiver(slug, empty, accept) {
  if (!sameParent() || !has(scanTargets, slug)) return
  let pending = false, consumed = false
  Object.defineProperty(window, 'HueKitWorkflowReceive', { value: async input => {
    if (pending || consumed || !sameParent() || !empty() || !input || input.type !== 'application/pdf'
      || !Number.isSafeInteger(input.size) || input.size < 5 || input.size > scanTargets[slug].limit) return false
    pending = true
    try {
      // Normalize cross-frame File objects. A Blob-backed File shares the immutable data.
      const file = new File([input], 'HueKit-scan.pdf', { type:'application/pdf' })
      if (file.size !== input.size || await file.slice(0,5).text() !== '%PDF-' || !empty()) return false
      consumed = (await accept(file)) === true
      return consumed
    } catch { return false } finally { pending = false }
  } })
}

// For file-input based tools, use their normal validation and state-update path.
export function chooseWorkflowFile(input, file) {
  const dt = new DataTransfer()
  dt.items.add(file)
  input.files = dt.files
  input.dispatchEvent(new Event('change', {bubbles:true}))
  return input.files[0]?.size === file.size
}

function desktopHandoff(target, file) {
  return new Promise(resolve => {
    let settled = false
    const finish = ok => { if (!settled) { settled = true; clearTimeout(timer); resolve(ok === true) } }
    const timer = setTimeout(()=>finish(false), 120000)
    try {
      if (!sameParent() || parent.dispatchEvent(new CustomEvent('hk-workflow-request',{
        cancelable:true, detail:{source:window, target, file, resolve:finish}
      }))) finish(false)
    } catch { finish(false) }
  })
}

function webHandoff(target,file) {
  // Stage before switching. Keep the original in its own tab memory on both success and failure.
  // Never send document bytes via URLs, storage, postMessage broadcasts, or a backend.
  return new Promise((resolve,reject)=>{
    const route = new URL('../'+target+'/index.html',document.baseURI)
    const dlg=document.createElement('dialog'), frame=document.createElement('iframe')
    dlg.className='wf-stage'; dlg.setAttribute('aria-label',scanTargets[target].label+' workspace')
    const bar=document.createElement('div'), label=document.createElement('span'), back=document.createElement('button')
    bar.className='wf-bar';label.setAttribute('role','status');label.textContent='Opening '+scanTargets[target].label+'…'
    back.type='button'; back.textContent='Cancel';bar.append(back,label)
    frame.title=scanTargets[target].label+' workspace';frame.style.visibility='hidden'
    dlg.append(bar,frame)
    let accepted=false,closed=false,seenLoad=false
    const close=reason=>{if(closed)return;closed=true;clearTimeout(timer);dlg.close();dlg.remove();if(!accepted){if(typeof reason==='string')reject(Error(reason+' Your scan is still here.'));else resolve(false)}}
    // Returning after import discards only the destination session, never the source scan.
    const askLeave=(go)=>{
      if(!accepted){close();return}
      if(dlg.querySelector('.wf-leave'))return
      const confirm=document.createElement('dialog');confirm.className='wf-leave'
      const h=document.createElement('h2'),p=document.createElement('p'),stay=document.createElement('button'),leave=document.createElement('button')
      h.textContent='Leave '+scanTargets[target].label+'?';h.id='wf-leave-heading';confirm.setAttribute('aria-labelledby',h.id)
      p.textContent='Download any changes you want to keep. Your original scan is still in the scanner.'
      stay.type=leave.type='button';stay.textContent='Cancel';leave.textContent='Continue anyway'
      stay.onclick=()=>confirm.close();leave.onclick=()=>{close();go?.()};confirm.addEventListener('close',()=>confirm.remove(),{once:true})
      confirm.append(h,p,stay,leave);dlg.append(confirm);confirm.showModal();stay.focus()
    }
    const timer=setTimeout(()=>close('The tool took too long to open.'),90000)
    back.onclick=()=>askLeave();dlg.oncancel=e=>{e.preventDefault();askLeave()}
    frame.addEventListener('load',async()=>{
      if(closed)return
      try{
        const win=frame.contentWindow
        if(seenLoad || !win || win.location.origin!==route.origin || win.location.pathname!==route.pathname) return close('Could not load the requested tool.')
        seenLoad=true
        for(let i=0;i<80 && !closed && typeof win.HueKitWorkflowReceive!=='function';i++)await new Promise(r=>setTimeout(r,75))
        if(closed)return
        if(typeof win.HueKitWorkflowReceive!=='function')return close('The tool did not finish starting.')
        if(!await win.HueKitWorkflowReceive(file))return close('The tool could not open this PDF.')
        if(closed)return
        clearTimeout(timer);accepted=true;back.textContent='Back to scan'
        label.textContent='Opened from Document Scanner';frame.style.visibility='visible';frame.focus()
        // The user can return to the hub normally without nesting another app inside this frame.
        win.document.addEventListener('click',e=>{
          const a=e.target.closest?.('a[href]');if(!a||a.hasAttribute('download')||e.ctrlKey||e.metaKey||e.shiftKey)return
          const u=new URL(a.href)
          if(u.origin===location.origin && (u.pathname===rootPath()||u.pathname===rootPath()+'index.html')){
            e.preventDefault();askLeave(()=>location.assign(u.href))
          }
        })
        resolve(true)
      }catch{close('Could not open the requested tool.')}
    })
    frame.src=route.href;document.body.append(dlg);dlg.showModal()
  })
}

export async function openScanIn(target,file) {
  if (!has(scanTargets,target))throw Error('Choose a supported tool.')
  const {limit,label}=scanTargets[target]
  if(file.size>limit)throw Error(label+' cannot open a scan this large. Choose a lower export quality or fewer pages; your scan is still here.')
  const ok=insideDesktop()?await desktopHandoff(target,file):await webHandoff(target,file)
  if(!ok)throw Error('The scan was not opened in '+label+'. Your pages are still here.')
}
