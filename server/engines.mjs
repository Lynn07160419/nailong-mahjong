import {RiichiGame} from './riichi.mjs';
import {SichuanGame} from './sichuan.mjs';
import {McrGame} from './mcr.mjs';
export const ENGINE_TYPES={riichi:RiichiGame,sichuan:SichuanGame,mcr:McrGame};
export function normalizeSettings(mode,settings={}){
  if(!Object.hasOwn(ENGINE_TYPES,mode))throw new Error('请选择日麻、川麻或国标麻将');
  if(mode==='riichi')return {length:settings.length==='east'?'east':'hanchan'};
  if(mode==='mcr')return {rounds:settings.rounds===16?16:4,ruleSetId:'mcr-wmo2014-v1'};
  return {rounds:settings.rounds===8?8:4};
}
export function createEngine(mode,options){
  if(!Object.hasOwn(ENGINE_TYPES,mode))throw new Error('不支持的麻将玩法');
  return new ENGINE_TYPES[mode](options);
}
