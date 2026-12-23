// The existing tool stays mounted while this decision is pending.
export function leaveDialog(){
  const dialog=document.createElement('dialog')
  dialog.className='hk-leave'
  dialog.setAttribute('aria-labelledby','hk-leave-title')
  dialog.setAttribute('aria-describedby','hk-leave-note')
  dialog.innerHTML='<div class="hk-leave-symbol" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4H5v16h5m5-13 5 5-5 5m5-5H9"/></svg></div><h2 id="hk-leave-title"></h2><p id="hk-leave-note">You have a file open. Export any work you want to keep before leaving this tool.</p><form method="dialog"><button value="cancel" autofocus>Cancel</button><button value="leave">Continue anyway</button></form>'
  document.body.append(dialog)
  return {get open(){return dialog.open}, ask(title,settle){
    if(dialog.open)return
    const origin=document.activeElement
    dialog.querySelector('h2').textContent='Leave '+title+'?'
    dialog.returnValue='cancel'
    dialog.addEventListener('close',()=>{
      const allowed=dialog.returnValue==='leave'
      if(!allowed&&origin?.isConnected)origin.focus({preventScroll:true})
      settle(allowed)
    },{once:true})
    dialog.showModal();dialog.querySelector('[value=cancel]').focus()
  }}
}
