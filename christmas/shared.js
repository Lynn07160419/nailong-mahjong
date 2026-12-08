const moduleURL = new URL(import.meta.url);
export const BASE_PATH = moduleURL.protocol === 'file:' ? '/' : new URL('./', moduleURL).pathname;

export const TYPES = Object.freeze({
  nai: { name: '奶蛙圆脸', group: 'family', image: BASE_PATH + 'assets/ui/christmas/round.webp' },
  stand: { name: '乖乖奶蛙', group: 'family', image: BASE_PATH + 'assets/ui/naiwa.webp' },
  happy: { name: '开心奶蛙', group: 'family', image: BASE_PATH + 'assets/ui/christmas/naiwa-stand.webp' },
  dog: { name: '奶狗', group: 'family', image: BASE_PATH + 'assets/ui/christmas/dog.webp' },
  chick: { name: '奶鸡', group: 'family', image: BASE_PATH + 'assets/ui/christmas/chick.webp' },
  egg: { name: '奶蛋', group: 'family', image: BASE_PATH + 'assets/ui/christmas/egg.webp' },
  mouse: { name: '奶鼠', group: 'family', image: BASE_PATH + 'assets/ui/christmas/mouse.webp' },
  cat: { name: '奶猫', group: 'family', image: BASE_PATH + 'assets/ui/christmas/cat.webp' },
  east: { name: '抱抱奶蛙', group: 'family', image: BASE_PATH + 'assets/ui/christmas/east.webp' },
  south: { name: '笑弯腰奶蛙', group: 'family', image: BASE_PATH + 'assets/ui/christmas/south.webp' },
  west: { name: '握手奶蛙', group: 'family', image: BASE_PATH + 'assets/ui/christmas/west.webp' },
  north: { name: '仰头笑奶蛙', group: 'family', image: BASE_PATH + 'assets/ui/christmas/north.webp' },
  bauble: { name: '圣诞球', group: 'holiday' },
  bow: { name: '蝴蝶结', group: 'holiday' },
  candy: { name: '拐杖糖', group: 'holiday' },
  bell: { name: '小铃铛', group: 'holiday' },
  star: { name: '小星星', group: 'holiday' },
  heart: { name: '小爱心', group: 'holiday' },
  penguin: { name: '奶泡企鹅', group: 'holiday' },
  pudding: { name: '布丁鹿', group: 'holiday' },
  cloud: { name: '奶盖云', group: 'holiday' },
});
export const COLORS = ['red', 'gold', 'pink', 'blue'];
// Preset security questions; people may also write their own.
export const SECURITY_QUESTIONS = Object.freeze(['我的小学叫什么名字？', '我第一只宠物叫什么？', '我最喜欢的一部电影是？', '我小时候的外号是？', '我出生的城市是？', '我最好的朋友叫什么名字？']);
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
