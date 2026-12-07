const moduleURL = new URL(import.meta.url);
export const BASE_PATH = moduleURL.protocol === 'file:' ? '/' : new URL('./', moduleURL).pathname;

export const TYPES = Object.freeze({
  nai: { name: '奶蛙圆脸', group: 'family', image: BASE_PATH + 'assets/generated/little-nailong-round-head.png' },
  stand: { name: '乖乖奶蛙', group: 'family', image: BASE_PATH + 'assets/ui/naiwa.webp' },
  dog: { name: '奶狗', group: 'family', image: BASE_PATH + 'assets/ui/naigou.webp' },
  chick: { name: '奶鸡', group: 'family', image: BASE_PATH + 'assets/ui/naiji.webp' },
  egg: { name: '奶蛋', group: 'family', image: BASE_PATH + 'assets/ui/naidan.webp' },
  happy: { name: '开心奶蛙', group: 'family', image: BASE_PATH + 'assets/sprites/red.png' },
  bauble: { name: '圣诞球', group: 'holiday' },
  bow: { name: '蝴蝶结', group: 'holiday' },
  candy: { name: '拐杖糖', group: 'holiday' },
  bell: { name: '小铃铛', group: 'holiday' },
  star: { name: '小星星', group: 'holiday' },
  heart: { name: '小爱心', group: 'holiday' },
});
export const COLORS = ['red', 'gold', 'pink', 'blue'];
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export function treeBounds(y) {
  const half = 6 + (clamp(y, 18, 81) - 18) * .49;
  return [50 - half, 50 + half];
}
export function treePoint(x, y) {
  const py = clamp(y, 18, 81);
  const [left, right] = treeBounds(py);
  return { x: Math.round(clamp(x, left, right) * 100) / 100, y: Math.round(py * 100) / 100 };
}
