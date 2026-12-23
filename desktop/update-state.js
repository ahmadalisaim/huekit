// Native check is explicitly injected so offline tests never contact a server.
export function updateState(check, render) {
  let phase='idle', candidate=null, epoch=0;
  const set=(state,extra={})=>{phase=state;render({phase,...extra});};
  async function release(item){if(item)await item.close().catch(()=>{});}
  return {
    async check(){if(!['idle','latest','error'].includes(phase))return;const id=++epoch;set('checking');
      try{const item=await check();if(id!==epoch){await release(item);return;}candidate=item;set(item?'available':'latest',item?{version:item.version,notes:item.body||''}:{});}
      catch{if(id===epoch)set('error',{message:'Could not check for updates. Check your connection and try again.'});}
    },
    confirm(){if(phase==='available')set('confirm',{version:candidate.version,notes:candidate.body||''});},
    async install(){if(phase!=='confirm'||!candidate)return;const item=candidate;candidate=null;let total=0,received=0;
      set('downloading',{received,total});try{await item.downloadAndInstall(e=>{
        if(e.event==='Started')total=e.data?.contentLength||0;
        if(e.event==='Progress')received+=e.data?.chunkLength||0;
        set(e.event==='Finished'?'installing':'downloading',{received,total});
      });set('installed');}catch{set('error',{message:'The update could not be completed. Check again to retry. Do not remove your current installation.'});}
      finally{await release(item);}
    },
    close(){if(['downloading','installing'].includes(phase))return false;++epoch;void release(candidate);candidate=null;set('idle');return true;}
  };
}
