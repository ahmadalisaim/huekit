// Usage: node desktop/update-native.test.mjs path/to/HueKit.exe current|unavailable|available INSTALLED_VERSION [EXPECTED_OFFER]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

if (process.platform !== 'win32' || !process.argv[2]) throw Error('Provide the built Windows application executable.');
const exe = await fs.realpath(process.argv[2]);
assert(/\.exe$/i.test(exe) && !/setup|install/i.test(path.basename(exe)), 'Use application EXE, not installer');
const mode=process.argv[3],version=process.argv[4];assert(['current','unavailable','available'].includes(mode)&&/^\d+\.\d+\.\d+$/.test(version||''),'Usage: node desktop/update-native.test.mjs PATH_TO_APP.exe current|unavailable|available INSTALLED_VERSION [EXPECTED_OFFER]');
const offer=process.argv[5];if(mode==='available')assert(/^\d+\.\d+\.\d+$/.test(offer||''));
const temp = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'huekit-smoke-'));
const profile = path.join(temp,'webview');
const started=performance.now(); const child = spawn(exe, [], {windowsHide:true,env:{...process.env, WEBVIEW2_USER_DATA_FOLDER:profile,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-address=127.0.0.1 --remote-debugging-port=0'},stdio:'ignore'});
let error, browser;
child.on('error', e=>error=e);
async function until(fn, desc, timeout=30000) {const end=Date.now()+timeout; while(Date.now()<end){if(error)throw error;if(child.exitCode!==null)throw Error('Application exited: '+child.exitCode);const value=await fn();if(value)return value;await sleep(200);}throw Error(desc);}
try {
 const socket = await until(async()=>{for(const root of [profile,path.join(profile,'EBWebView')]){
 const raw=await fs.readFile(path.join(root,'DevToolsActivePort'),'utf8').catch(()=>null);
 const m=raw?.trim().match(/^(\d+)\r?\n(\/devtools\/browser\/[a-z\d-]+)$/i);
 if(m && +m[1]>0 && +m[1]<65536)return 'ws://127.0.0.1:'+m[1]+m[2];
 }},'No test-profile WebView2 debug endpoint. Native smoke unverified; do not attach to an existing browser.');
 browser=await chromium.connectOverCDP(socket,{timeout:15000});
 const isApp=url=>/^https?:\/\/tauri\.localhost(?:\/|$)/i.test(url);
 const page=await until(()=>browser.contexts().flatMap(c=>c.pages()).find(p=>isApp(p.url())), 'Packaged local Tauri page did not load.');
// The only real network access is the app's manual native check, never an install.
 const dlg=page.locator('.hk-update-dialog');const button=page.getByRole('button',{name:'Check for updates',exact:true});await button.waitFor();assert(!await dlg.isVisible());assert.equal(await dlg.locator('.hk-up-version').textContent(),'Installed version '+version);await button.click();await dlg.waitFor();const status=dlg.getByRole('status');await page.waitForFunction(()=>{const s=document.querySelector('.hk-update-dialog [role=status]')?.textContent;return !!s&&!s.includes('Checking')&&!s.includes('Check whether');},null,{timeout:45000});const msg=await status.innerText();if(mode==='current')assert.match(msg,/up to date/i);else if(mode==='available'){assert.equal(msg,'Version '+offer+' is available.');await dlg.getByRole('button',{name:'Review update'}).waitFor();}else assert.match(msg,/could not check for updates/i);assert.equal(await dlg.getByRole('button',{name:'Download and install'}).count(),0);await dlg.getByRole('button',{name:'Close',exact:true}).click();assert(!await dlg.isVisible());console.log('PASS packaged updater ('+version+'): '+msg+' No download or install requested.');
} finally {
 if(browser) await browser.close().catch(()=>{});
 if(child.pid && child.exitCode===null)child.kill();
 if(path.dirname(temp)===await fs.realpath(os.tmpdir()) && path.basename(temp).startsWith('huekit-smoke-'))await fs.rm(temp,{recursive:true,force:true,maxRetries:10,retryDelay:300}).catch(()=>console.warn('Temporary smoke profile still in use:',temp));
}