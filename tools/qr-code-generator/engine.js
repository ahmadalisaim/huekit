import qr from './vendor/qrcode.mjs'
const utf8=new TextEncoder()
qr.stringToBytes=text=>Array.from(utf8.encode(text))
const fail=message=>{throw new Error(message)}
const wifiEscape=s=>s.replace(/([\\;:,"])/g,'\\$1')
const cardEscape=s=>s.replace(/\\/g,'\\\\').replace(/\r\n|\n|\r/g,'\\n').replace(/([;,])/g,'\\$1')
// vCard lines are folded by octets, never in the middle of a character.
function fold(line){let result='',n=0;for(const c of line){const bytes=utf8.encode(c).length;if(n+bytes>75){result+='\r\n ';n=1}result+=c;n+=bytes}return result}
export function payload(d){
  switch(d.kind){
    case 'url':{const raw=d.url.trim();if(!raw)return '';let url;try{url=new URL(raw)}catch{}if(!url||!/^https?:$/.test(url.protocol)||!/^https?:\/\//i.test(raw)||/\s/.test(raw))fail('Enter a full URL starting with https:// or http://.');return url.href}
    case 'text':return d.text.trim()?d.text:''
    case 'wifi':{if(!d.ssid)return '';if(utf8.encode(d.ssid).length>32)fail('Network names can contain up to 32 bytes.');if(!['WPA','WEP','nopass'].includes(d.security))fail('Choose a supported network type.');if(d.security!=='nopass'&&!d.password)fail('Enter the Wi-Fi password.');return 'WIFI:T:'+d.security+';S:'+wifiEscape(d.ssid)+';'+(d.security==='nopass'?'':'P:'+wifiEscape(d.password)+';')+(d.hidden?'H:true;':'')+';'}
    case 'contact':{const family=d.family.trim(),given=d.given.trim();if(!family&&!given)return '';if(d.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email))fail('Check the email address.');return ['BEGIN:VCARD','VERSION:3.0','N:'+cardEscape(family)+';'+cardEscape(given)+';;;','FN:'+cardEscape([given,family].filter(Boolean).join(' ')),...(d.phone?['TEL:'+cardEscape(d.phone)]:[]),...(d.email?['EMAIL:'+cardEscape(d.email)]:[]),'END:VCARD'].map(fold).join('\r\n')+'\r\n'}
    default:fail('Choose a content type.')
  }
}
export const inks={Black:'#15151a',Indigo:'#38358d',Forest:'#164934',Burgundy:'#722247'}
export function matrix(data,ecc='M'){
  if(!['L','M','Q','H'].includes(ecc))fail('Choose a recovery level.')
  if(!data||utf8.encode(data).length>({L:2953,M:2331,Q:1663,H:1273}[ecc]))fail('Too much content for this recovery level. Shorten it or choose a lower level.')
  const code=qr(0,ecc);code.addData(data,'Byte');code.make();return code
}
export function render(code,ink){
  if(!Object.values(inks).includes(ink))fail('Choose a high-contrast ink.')
  const n=code.getModuleCount(),side=n+8,scale=Math.ceil(1024/side),size=scale*side
  const lines=[]
  for(let y=0;y<n;y++)for(let x=0;x<n;){if(!code.isDark(y,x)){x++;continue}let end=x+1;while(end<n&&code.isDark(y,end))end++;lines.push([x+4,y+4,end-x]);x=end}
  const path=lines.map(([x,y,w])=>'M'+x+' '+y+'h'+w+'v1h-'+w+'z').join('')
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'" viewBox="0 0 '+side+' '+side+'" shape-rendering="crispEdges"><rect width="'+side+'" height="'+side+'" fill="#fff"/><path fill="'+ink+'" d="'+path+'"/></svg>'
  return {svg,lines,scale,size}
}
