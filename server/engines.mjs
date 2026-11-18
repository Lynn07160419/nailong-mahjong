import {RiichiGame} from './riichi.mjs';
import {SichuanGame} from './sichuan.mjs';
import {McrGame} from './mcr.mjs';
import {DEFAULT_BOT_LEVEL,isBotLevel} from '../game/bot-levels.js';
export const ENGINE_TYPES={riichi:RiichiGame,sichuan:SichuanGame,mcr:McrGame};
export function normalizeSettings(mode,settings={}){
  if(!Object.hasOwn(ENGINE_TYPES,mode))throw new Error('请选择日麻、川麻或国标麻将');
  const botLevel=settings.botLevel??DEFAULT_BOT_LEVEL;
  if(!isBotLevel(botLevel))throw new Error('机器人难度请选择低、中或高');
  if(mode==='riichi')return {length:settings.length==='east'?'east':'hanchan',botLevel};
  if(mode==='mcr')return {rounds:settings.rounds===16?16:4,ruleSetId:'mcr-wmo2014-v1',botLevel};
  return {rounds:settings.rounds===8?8:4,botLevel};
}
export function createEngine(mode,options){
  if(!Object.hasOwn(ENGINE_TYPES,mode))throw new Error('不支持的麻将玩法');
  return new ENGINE_TYPES[mode](options);
}
