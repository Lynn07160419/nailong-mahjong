import {tileName,SUITS} from '../game/tiles.js';
import {createHandEvaluator} from './bots.mjs';
import {createMcrEvaluator} from './mcr-bot.mjs';
import {defenseContext,frequencies} from './bot-evaluation.mjs';

const without=(codes,code)=>{const rest=[...codes];rest.splice(rest.indexOf(code),1);return rest;};
const isolated=(code,codes)=>{
  const counts=frequencies(codes);
  return counts[code]===1&&(code[0]==='z'||![-2,-1,1,2].some(d=>counts[code[0]+(+code[1]+d)]));
};

function defensiveTip(view,rows,actual,turn,risk){
  const bestDistance=Math.min(...rows.map(row=>row.shanten));
  const alternatives=rows.filter(row=>row.code!==actual.code&&row.danger<actual.danger*.65&&
    row.shanten<=bestDistance+(bestDistance>=2?1:0)&&
    (bestDistance>=2||row.available>=actual.available*.8)&&
    (bestDistance>0||row.shanten===0&&row.available>=actual.available)&&
    !(view.mode==='mcr'&&row.shanten===0&&row.legalWaits<actual.legalWaits)&&
    !(view.mode==='sichuan'&&bestDistance<=1&&row.potential<actual.potential)&&
    risk.opponents.every(p=>risk.against(p,row.code)<=risk.against(p,actual.code)+.05))
    .sort((a,b)=>a.danger-b.danger||a.shanten-b.shanten||b.available-a.available);
  for(const other of risk.opponents.toSorted((a,b)=>risk.against(b,actual.code)-risk.against(a,actual.code))){
    if(!other.pressure||risk.against(other,actual.code)<.35)continue;
    const safer=alternatives.find(row=>risk.against(other,row.code)<risk.against(other,actual.code)*.6);
    if(!safer)continue;
    const p=other.player,from=tileName(actual.code),to=tileName(safer.code),safe=risk.safeReason(other,safer.code);
    const evidence={turn,played:actual.code,suggested:safer.code,opponent:p.seat,actualRisk:actual.danger,suggestedRisk:safer.danger};
    if(safe==='riichi')return {id:'defend-riichi',title:'别人立直了，先看看能不能防一手',priority:115,evidence,
      text:`${p.wind}家已经立直，你第 ${turn} 次打了${from}。当时手里还有他打过的${to}，对他是安全的。${bestDistance>=2?'自己的牌离听牌还远，可以先打这张，防住这一家。':'先打这张也不会离听牌更远，可以顺便防住这一家。'}`};
    if(safe==='missing')return {id:'defend-missing',title:'先看定缺，少给对手送牌',priority:112,evidence,
      text:`${p.wind}家${p.melds.length>=3?`已经亮出 ${p.melds.length} 组牌，`:'这时可能已经接近听牌，'}而且定缺${SUITS[p.missing]}。你第 ${turn} 次打了${from}；想稳一点，可以先打手里的${to}。他不能用缺门的牌胡，先防住这一家。`};
    if(other.flushSuit&&actual.code[0]===other.flushSuit&&safer.code[0]!==other.flushSuit)return {
      id:'defend-flush',title:'对手亮了同种花色，出这门牌要留意',priority:110,evidence,
      text:`${p.wind}家已经亮出 ${other.open.filter(m=>m.tiles.some(c=>c[0]===other.flushSuit)).length} 组${SUITS[other.flushSuit]}子，可能在做${other.open.some(m=>m.tiles.some(c=>c[0]==='z'))?'混一色':'清一色'}。你第 ${turn} 次打了${from}，也是这一门。当时可以先考虑${to}，相对稳妥一些。`};
    let reason='';
    if(safer.code[0]==='z'&&(risk.seen[safer.code]||0)>=2)reason=`自己手里加上桌面，已经能数到 ${risk.seen[safer.code]} 张${to}，而字牌又不能凑顺子。`;
    else if((risk.table[safer.code]||0)>0&&!risk.table[actual.code])reason=`${to}已经在桌上见过，${from}还没出过；结合当时露面的牌，先打${to}相对稳妥。`;
    if(!reason)continue;
    if(p.melds.length>=3)return {id:'defend-open',title:'对手已经成了几组，出牌缓一缓',priority:108,evidence,
      text:`${p.wind}家已经亮出 ${p.melds.length} 组牌，可能快听牌了。你第 ${turn} 次打了${from}，当时也可以考虑${to}。${reason}`};
    if(other.late)return {id:'defend-late',title:'牌快摸完了，多留意还没出过的牌',priority:106,evidence,
      text:`你第 ${turn} 次打${from}时，牌墙只剩 ${view.remaining} 张。${reason}${bestDistance===0?'这样也能保住听牌，多一分防备。':'自己的牌还没听时，可以先防一手。'}`};
  }
  return null;
}

// Keep one supported lesson per seat, not a replay of everyone's private hands.
export function syncRoundReview(room){
  if(!room.engine){room.review=null;return null;}
  if(room.review?.round!==room.engine.roundKey){
    room.review={round:room.engine.roundKey,seats:Array.from({length:4},()=>({actions:0,discards:0,tip:null}))};
  }
  return room.review;
}

/** Inspect only the view available at the time of the accepted human decision. */
export function analyzeDecision(view,seat,choice){
  const option=view.options.find(o=>o.id===choice);
  if(!option||option.kind==='continue')return null;
  const result={actions:1,discards:0,tip:null};
  if(!['discard','riichi'].includes(option.kind))return result;
  result.discards=1;
  const me=view.players[seat],codes=me.hand.map(t=>t.code),played=option.tile.slice(0,2),turn=me.river.length+1;
  // Forced discards and flower replacement are not strategic mistakes.
  if(me.riichi||codes.some(c=>c[0]==='f'||c[0]===me.missing))return result;
  const discards=[...new Set(view.options.filter(o=>o.kind==='discard').map(o=>o.tile.slice(0,2)))];
  if(discards.length<2)return result;
  const evaluate=view.mode==='mcr'?createMcrEvaluator(view,seat):createHandEvaluator(view,me);
  const risk=defenseContext(view,seat);
  const rows=discards.map(code=>({code,...evaluate(without(codes,code)),danger:risk.total(code)}));
  const actual=rows.find(row=>row.code===played);if(!actual)return result;
  const evidence={turn,played};
  const tip=(id,title,text,priority,extra={})=>{result.tip={id,title,text,priority,evidence:{...evidence,...extra}};return result;};

  if(option.kind==='discard'){
    const defense=defensiveTip(view,rows,actual,turn,risk);
    if(defense){result.tip=defense;return result;}
  }

  const candidates=rows.filter(row=>row.danger<=actual.danger&&
    // Do not sacrifice a valuable Sichuan hand or recommend a zero-point MCR wait.
    !(view.mode==='sichuan'&&row.potential<actual.potential)&&
    !(view.mode==='mcr'&&(row.shanten===0&&!row.legalWaits||actual.estimate>=8&&row.estimate<8)));
  const best=candidates.sort((a,b)=>a.shanten-b.shanten||b.available-a.available)[0];
  if(best&&best.code!==played){
    const faster=actual.shanten>best.shanten,more=actual.shanten===best.shanten&&best.available>=actual.available+6;
    if(faster||more){
      const extra={suggested:best.code,actualDistance:actual.shanten,suggestedDistance:best.shanten,actualAvailable:actual.available,suggestedAvailable:best.available};
      const neighbors=[...new Set(codes.filter(c=>c!==played&&c[0]===played[0]&&c[0]!=='z'&&Math.abs(+c[1]-+played[1])<=2))];
      if(isolated(best.code,codes)&&neighbors.length)return tip('keep-connected','先处理孤张，留住能接上的牌',
        `你第 ${turn} 次打了${tileName(played)}，那时${tileName(best.code)}还单着。想快点听牌，可以先打${tileName(best.code)}，留下${tileName(played)}和${neighbors.slice(0,2).map(tileName).join('、')}凑顺子。`,
        faster?100:80,extra);
      if(faster)return tip('keep-progress','想快点听牌，可以换一张打',
        `你第 ${turn} 次打了${tileName(played)}。按当时的手牌，先打${tileName(best.code)}会离听牌更近。下次想快点听牌，先看看哪些牌已经搭上了，尽量把它们留下。`,90,extra);
      return tip('more-outs','拿不准时，留更好接的那边',
        `第 ${turn} 次出牌时，打${tileName(played)}或${tileName(best.code)}离听牌一样远。按当时看得到的牌算，打${tileName(best.code)}后还可能接上 ${best.available} 张有用的牌，比打${tileName(played)}多 ${best.available-actual.available} 张。下次可以比比哪边更好接。`,70,extra);
    }
  }
  if(best&&actual.shanten===best.shanten&&actual.available===best.available&&isolated(played,codes)){
    return tip('keep-good-choice','这次先打孤张，挺合适',
      `你第 ${turn} 次先打了单着的${tileName(played)}，把更好搭配的牌留在手里。下次也可以先找这种牌，再考虑要不要拆对子、拆相连的牌。`,10);
  }
  return result;
}

export function recordDecision(review,seat,result){
  if(!result)return;
  const own=review.seats[seat];own.actions+=result.actions;own.discards+=result.discards;
  if(result.tip&&(!own.tip||result.tip.priority>own.tip.priority))own.tip=result.tip;
}

export function adviceFor(room,seat){
  const own=syncRoundReview(room)?.seats[seat];
  if(own?.tip)return {title:own.tip.title,text:own.tip.text};
  if(!own?.discards)return {title:'下局试试先找孤张',text:'选牌时，先找找哪张既没有对子，旁边也没有同花色能接上的牌。可以先考虑打它，把已经搭好的牌留下。'};
  return {title:'出牌前，看看它还能和谁凑一组',text:`这局你自己选着打了 ${own.discards} 张牌。下局出牌前，再看一眼这张牌能不能凑对子、凑顺子。能搭上的牌，别急着拆。`};
}
