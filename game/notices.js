export function newCalls(history,cursor){
  const latest=Math.max(cursor??0,...history.map(h=>h.id||0));
  return {cursor:latest,calls:cursor===null?[]:history.filter(h=>h.id>cursor&&h.call)};
}

export function createNotices(){
  const region=document.createElement('div');region.id='action-notices';region.setAttribute('role','status');region.setAttribute('aria-live','polite');document.body.append(region);
  let code=null,cursor=null;
  return room=>{
    if(room?.code!==code){region.replaceChildren();code=room?.code;cursor=null;}
    const result=newCalls(room?.game?.history||[],cursor);cursor=result.cursor;
    if(document.hidden)return;
    for(const call of result.calls){
      if(call.call==='补花')continue;
      const el=document.createElement('div');el.className='action-notice';el.dataset.kind=call.call;
      const name=document.createElement('span'),label=document.createElement('strong');
      name.textContent=room.players[call.seat]?.name||'奶友';label.textContent=call.call;
      el.append(name,label);region.append(el);
      while(region.childElementCount>4)region.firstElementChild.remove();
      setTimeout(()=>el.remove(),3600);
    }
  };
}
