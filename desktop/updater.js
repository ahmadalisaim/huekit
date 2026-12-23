import {check} from '@tauri-apps/plugin-updater';
import conf from '../src-tauri/tauri.conf.json';
import {updateState} from './update-state.js';
import './updater.css';
export function mountUpdater(actions){
 const button=document.createElement('button');button.type='button';button.className='hk-chrome-button hk-update-open';button.title='Check for updates';button.setAttribute('aria-label',button.title);
 button.innerHTML='<svg class="hk-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>';actions.append(button);
 const d=document.createElement('dialog');d.className='hk-update-dialog';d.setAttribute('aria-labelledby','hk-up-title');
 d.innerHTML='<header><small>HUEKIT DESKTOP</small><h2 id="hk-up-title">Software updates</h2><p class="hk-up-version"></p></header><section><p role="status" aria-live="polite"></p><progress hidden></progress><details hidden><summary>Release notes</summary><pre></pre></details></section><footer><button type="button" class="hk-up-close">Close</button><button type="button" class="hk-up-primary"></button></footer>';document.body.append(d);
 d.querySelector('.hk-up-version').textContent='Installed version '+conf.version;
 const status=d.querySelector('[role=status]'),notes=d.querySelector('details'),progress=d.querySelector('progress'),primary=d.querySelector('.hk-up-primary'),close=d.querySelector('.hk-up-close');
 let phase='idle';const ctl=updateState(()=>check(),s=>{
  phase=s.phase;const active=['downloading','installing'].includes(phase);close.disabled=active;close.textContent=phase==='confirm'?'Not now':'Close';
  const labels={idle:'Check now',available:'Review update',confirm:'Download and install',error:'Check again',latest:'Check again'};
  primary.hidden=!labels[phase];primary.textContent=labels[phase]||'';
  const texts={idle:'Check whether a newer version is available.',checking:'Checking for updates…',latest:'You’re up to date.',available:'Version '+s.version+' is available.',confirm:'Save or export any open documents first. Installing version '+s.version+' will close HueKit on Windows.',downloading:'Downloading update…',installing:'Download complete. Verifying and installing…',installed:'Installation completed. Reopen HueKit if it has closed.',error:s.message};
  status.textContent=texts[phase];notes.hidden=!s.notes;notes.querySelector('pre').textContent=s.notes||'';progress.hidden=!active;progress.removeAttribute('value');
  if(phase==='downloading'&&s.total>0){progress.max=s.total;progress.value=s.received;status.textContent='Downloading update: '+Math.min(100,Math.round(100*s.received/s.total))+'%';}
 });
 const dismiss=()=>{if(ctl.close()){d.close();button.focus();}};
 close.onclick=dismiss;d.oncancel=e=>{e.preventDefault();dismiss();};primary.onclick=()=>{if(phase==='available')ctl.confirm();else if(phase==='confirm')void ctl.install();else void ctl.check();};
 button.onclick=()=>{if(d.open)return;ctl.close();d.showModal();void ctl.check();};
}
