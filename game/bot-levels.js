export const BOT_LEVELS=Object.freeze({
  low:{label:'低',description:'先凑对子和顺子，适合练手'},
  medium:{label:'中',description:'会留好接的牌，吃碰杠更谨慎'},
  high:{label:'高',description:'会算得分，也会防着别人胡牌'}
});
export const DEFAULT_BOT_LEVEL='medium';
export const isBotLevel=level=>typeof level==='string'&&Object.hasOwn(BOT_LEVELS,level);
