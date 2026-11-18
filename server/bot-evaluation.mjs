export const frequencies=codes=>{const counts={};for(const code of codes)counts[code]=(counts[code]||0)+1;return counts;};
export function handShape(codes){
  const counts=frequencies(codes);
  return codes.reduce((score,c)=>score+(counts[c]>1?2:0)+(c[0]==='z'?0:[-2,-1,1,2].reduce((n,d)=>n+(counts[c[0]+(+c[1]+d)]||0)/Math.abs(d),0)),0);
}
// Relative risk, not a calibrated probability. Only use this seat's hand and
// public evidence. A fourth visible number tile can still complete a sequence.
export function defenseContext(view,seat){
  const publicTiles=[...(view.dora||[]),...view.players.flatMap(p=>[
    ...p.river.filter(t=>!t.called).map(t=>t.code),...p.melds.flatMap(m=>m.tiles),
    ...(p.seat!==seat&&p.revealed&&p.hand?p.hand.map(t=>t.code):[])
  ])].filter(c=>/^[mpsz][1-9]$/.test(c));
  const table=frequencies(publicTiles),seen=frequencies([...view.players[seat].hand.map(t=>t.code),...publicTiles]);
  const left=code=>Math.max(0,4-(seen[code]||0));
  const opponents=view.players.filter(p=>p.seat!==seat&&!p.won).map(p=>{
    const open=p.melds.filter(m=>!m.concealed),suited=open.flatMap(m=>m.tiles).filter(c=>'mps'.includes(c[0]));
    const suits=new Set(suited.map(c=>c[0])),suitedGroups=open.filter(m=>m.tiles.some(c=>'mps'.includes(c[0]))).length;
    const possibleSuit=suits.size===1&&suitedGroups>=2?[...suits][0]:null;
    const outside=possibleSuit?p.river.filter(t=>t.code[0]!==possibleSuit&&t.code[0]!=='z').length:0;
    const flushSuit=possibleSuit&&(outside>=3||open.length>=3||view.remaining<=24)?possibleSuit:null;
    const late=view.remaining<=12&&p.river.length>=6;
    const pressure=p.riichi?3:p.melds.length>=3?2:flushSuit?1.5:p.melds.length>=2&&view.remaining<=24?1.2:late?.8:0;
    return {player:p,open,flushSuit,late,pressure};
  });
  const safeReason=(opponent,code)=>view.mode==='sichuan'&&opponent.player.missing===code[0]?'missing':
    view.mode==='riichi'&&opponent.player.riichi&&opponent.player.river.some(t=>t.code===code)?'riichi':null;
  const against=(opponent,code)=>{
    if(!opponent.pressure||safeReason(opponent,code))return 0;
    const p=opponent.player,n=+code[1],s=code[0],copies=left(code);
    let shape=copies>=2?.65:copies===1?.3:0;
    if(s!=='z'&&p.melds.length<4){
      for(const pair of [[n-2,n-1],[n-1,n+1],[n+1,n+2]]){
        if(pair.some(x=>x<1||x>9))continue;
        shape+=.35*Math.min(left(s+pair[0]),left(s+pair[1]))/4;
      }
    }
    // Closed special hands may wait on a lone honor or terminal, even when
    // the other three copies are visible. Open hands cannot take that route.
    if(!p.melds.length&&(s==='z'||n===1||n===9))shape+=.04;
    const suitWeight=!opponent.flushSuit?1:s===opponent.flushSuit?1.7:s==='z'?1.2:.6;
    return opponent.pressure*shape*suitWeight;
  };
  return {table,seen,opponents,safeReason,against,total:code=>opponents.reduce((sum,p)=>sum+against(p,code),0)};
}
export const discardDanger=(view,seat,code)=>defenseContext(view,seat).total(code);
