import createCore from './vendor/mcr-core.mjs';
import {readFileSync} from 'node:fs';
import {sortCodes} from '../game/tiles.js';
const core=await createCore();
export const MCR_VERSION=JSON.parse(readFileSync(new URL('./vendor/mcr-core-version.json',import.meta.url),'utf8'));
export const MCR_RULE_SET='mcr-wmo2014-v1';
export const MCR_CODES=['m','p','s'].flatMap(s=>Array.from({length:9},(_,i)=>s+(i+1))).concat(Array.from({length:7},(_,i)=>'z'+(i+1)));
// Explicit honor mapping: our z5 = white, while the C++ core's 0x45 = red.
const honors={z1:0x41,z2:0x42,z3:0x43,z4:0x44,z5:0x47,z6:0x46,z7:0x45};
const encode=code=>honors[code]||({m:0x10,s:0x20,p:0x30}[code[0]]+Number(code[1]));
const decoded=Object.fromEntries(MCR_CODES.map(c=>[encode(c),c]));
const input=core._malloc(26*4),output=core._malloc(128*4);
const rawName=i=>core.UTF8ToString(core._mcr_fan_name(i));
const names={绿一色:'黑一色','独听・边张':'边张','独听・嵌张':'坎张','独听・单钓':'单调将'};
export const MCR_PATTERNS=Array.from({length:core._mcr_fan_count()-1},(_,i)=>({id:i+1,name:names[rawName(i+1)]||rawName(i+1),points:core._mcr_fan_value(i+1)}));
const pack=m=>{
  const tiles=m.tiles.toSorted(sortCodes),type=tiles.length===4?3:tiles.every(c=>c===tiles[0])?2:1;
  return ((m.concealed?0:1)<<12)|(type<<8)|encode(tiles[type===1?1:0]);
};
function load(tiles,melds,extra={}){
  const values=new Int32Array(26);values[0]=tiles.length;tiles.forEach((c,i)=>values[i+1]=encode(c));values[15]=melds.length;
  melds.forEach((m,i)=>values[16+i]=pack(m));values[20]=extra.win?encode(extra.win):0;values[21]=extra.flags||0;values[22]=extra.seatWind||0;values[23]=extra.roundWind||0;values[24]=extra.flowers||0;
  core.HEAP32.set(values,input/4);
}
export class McrCoreError extends Error{constructor(message){super(message);this.name='McrCoreError';}}
function validate(tiles,melds,win){
  const all=[...tiles,...melds.flatMap(m=>m.tiles),...(win?[win]:[])];
  if(all.some(c=>!MCR_CODES.includes(c)))throw new McrCoreError('国标计分收到无效牌码');
  const counts={};for(const c of all)if((counts[c]=(counts[c]||0)+1)>4)throw new McrCoreError('国标计分收到超过四张的同种牌');
}
function groups(result,tiles,melds,win,patterns){
  const full=[...tiles,win].toSorted(sortCodes),knitted=result.slice(100,109).filter(Boolean).map(x=>decoded[x]);
  const packs=result.slice(90,95),fromPack=p=>{
    const code=decoded[p&255],n=Number(code[1]),s=code[0],type=(p>>8)&15;
    return {kind:({1:'顺子',2:'刻子',3:'杠',4:'将牌'})[type],tiles:type===1?[s+(n-1),code,s+(n+1)]:Array(type===4?2:type===3?4:3).fill(code)};
  };
  if(knitted.length)return [{kind:'组合龙',tiles:knitted},...packs.slice(melds.length?4:3).filter(Boolean).map(fromPack)];
  if(packs.some(Boolean))return packs.slice(melds.length).filter(Boolean).map(fromPack);
  if(patterns.some(p=>['七对','连七对'].includes(p.name))){const out=[];for(let i=0;i<full.length;i+=2)out.push({kind:'对子',tiles:full.slice(i,i+2)});return out;}
  if(patterns.some(p=>p.name==='九莲宝灯'))return [{kind:'九莲牌型',tiles:tiles.toSorted(sortCodes)},{kind:'胡牌张',tiles:[win]}];
  if(patterns.some(p=>p.name==='十三幺')){const pair=full.find((c,i)=>full.indexOf(c)!==i),rest=[...full];rest.splice(rest.indexOf(pair),1);rest.splice(rest.indexOf(pair),1);return [{kind:'幺九字牌',tiles:rest},{kind:'将牌',tiles:[pair,pair]}];}
  return ['m','p','s','z'].map(s=>({kind:s==='z'?'字牌':'不靠牌',tiles:full.filter(c=>c[0]===s)})).filter(g=>g.tiles.length);
}
/** concealed excludes the winning tile; publicBeforeWin excludes the current discard. */
export function evaluateMcr({concealed,melds=[],winningTile,seatWind=0,roundWind=0,selfDraw=false,drawSource='normal',publicBeforeWin=[],wallRemaining=1,flowers=0,robKong=false}){
  if(concealed.length+melds.length*3!==13||concealed.some(c=>c[0]==='f'))return {complete:false,legal:false,reason:'牌型尚未完成'};
  validate(concealed,melds,winningTile);
  const last=publicBeforeWin.filter(c=>c===winningTile).length===3;
  const flags=(selfDraw?1:0)|(last?2:0)|((robKong||selfDraw&&drawSource==='kong')?4:0)|(wallRemaining===0?8:0);
  load(concealed,melds,{win:winningTile,flags,seatWind,roundWind,flowers});
  const total=core._mcr_eval(input,output),result=Array.from(core.HEAP32.subarray(output/4,output/4+128));
  if(total===-3)return {complete:false,legal:false,reason:'牌型尚未完成'};
  if(total<0)throw new McrCoreError('国标算番核心返回异常 '+total);
  const patterns=MCR_PATTERNS.filter(p=>result[p.id]).map(p=>({...p,count:result[p.id],total:p.points*result[p.id]}));
  const qualifyingPoints=total-flowers;
  return {complete:true,legal:qualifyingPoints>=8,reason:qualifyingPoints>=8?'可以胡牌':`非花牌番种只有 ${qualifyingPoints} 分，需满 8 分`,qualifyingPoints,flowerPoints:flowers,totalFanPoints:total,patterns,winningGroups:groups(result,concealed,melds,winningTile,patterns)};
}
export function mcrDistance(concealed,melds=[]){
  if(concealed.some(c=>c[0]==='f'))return {shanten:9,useful:[]};
  validate(concealed,melds);load(concealed,melds);core._mcr_distance(input,output);
  const result=Array.from(core.HEAP32.subarray(output/4,output/4+35));return {shanten:result[0],useful:result.slice(1).filter(Boolean).map(x=>decoded[x])};
}
export function mcrPayments(winner,from,fanPoints){
  if(!Number.isInteger(fanPoints)||fanPoints<8)throw new McrCoreError('无效的国标支付分数');
  return [0,1,2,3].filter(s=>s!==winner).map(seat=>({from:seat,to:winner,amount:8+(from===null||seat===from?fanPoints:0),reason:from===null?`自摸：底分 8 ＋ 番种分 ${fanPoints}`:seat===from?`点和：底分 8 ＋ 番种分 ${fanPoints}`:'未胡牌：底分 8'}));
}
