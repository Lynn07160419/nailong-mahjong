// One ID per page opening. Retrying a failed request keeps the same ID.
export async function recordPageOpen({endpoint=new URL('../api/visits',import.meta.url),fetchImpl=globalThis.fetch,id,wait=ms=>new Promise(done=>setTimeout(done,ms))}={}){
  try{
    id||=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    for(let attempt=0;attempt<3;attempt++){
      try{
        const response=await fetchImpl(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id}),credentials:'omit',cache:'no-store',keepalive:true,signal:globalThis.AbortSignal?.timeout?.(8000)});
        if(response.ok||response.status<500)return response.ok;
      }catch{}
      if(attempt<2)await wait(1000*(attempt+1));
    }
  }catch{}
  return false;
}

if(typeof window!=='undefined'){
  const open=()=>void recordPageOpen();
  // Prerendering is not a visit until the user actually opens the page.
  if(document.prerendering)document.addEventListener('prerenderingchange',open,{once:true});else open();
  window.addEventListener('pageshow',event=>{if(event.persisted)open();});
}
