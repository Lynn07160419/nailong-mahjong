export const SUITS = { m: '万', p: '筒', s: '条' };
export const WINDS = ['东', '南', '西', '北'];
const HONORS = ['east', 'south', 'west', 'north', 'white', 'green', 'red'];
const HONOR_NAMES = ['东风', '南风', '西风', '北风', '白板', '发财', '红中'];
const NUMBERS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
export function faceId(code) {
  if (!code || code === '_') return 'back';
  const n = Number(code[1]) || 5;
  return code[0] === 'z' ? `honor-${HONORS[n - 1]}` : `${{m:'wan',p:'dots',s:'bamboo'}[code[0]]}-${n}`;
}
export function tileName(code) {
  if (!code || code === '_') return '暗牌';
  return code[0] === 'z' ? HONOR_NAMES[Number(code[1])-1] : `${NUMBERS[(Number(code[1]) || 5)-1]}${SUITS[code[0]]}`;
}
export function tileImage(code) {
  const url=new URL(`../assets/tiles/${faceId(code)}.png?v=1.5.0`,import.meta.url);
  return url.pathname+url.search;
}
export function sortCodes(a,b) { return 'mpsz'.indexOf(a[0]) - 'mpsz'.indexOf(b[0]) || Number(a[1])-Number(b[1]); }
export function meldCodes(meld) { return (meld.match(/\d/g) || []).map(n => meld[0] + n); }
export function compactCodes(text) {
  return (text.split(',')[0].match(/[mpsz]\d+/g) || []).flatMap(group => [...group.slice(1)].map(n=>group[0]+n));
}
