const manifest = await fetch('assets/tiles/manifest.json?v=1.5.0').then(r => {
  if (!r.ok) throw new Error('牌面文件尚未生成');
  return r.json();
});
const faces = manifest.tiles.filter(t => t.suit !== 'back');
const groups = [
  ['dots', '筒子', '奶蛙的眼，奶蛋的圆。', '01'],
  ['bamboo', '条子', '奶鸡一条，奶鼠成节。', '02'],
  ['wan', '万子', '奶狗，就是“万”。', '03'],
  ['honors', '风箭', '伸手分东西，俯仰分南北。', '04'],
  ['flowers', '花牌', '奶蛋开花，奶家过四季。', '05']
];
const byId = new Map(manifest.tiles.map(t => [t.id, t]));
const catalog = document.querySelector('#tile-catalog');
let activeFilter = 'all';
let activeTile = 0;
let hand = [];
const dialog = document.querySelector('#tile-dialog');

function tileButton(tile, className = 'tile-item') {
  const b = document.createElement('button');
  b.className = className;
  b.dataset.tile = tile.id;
  b.setAttribute('aria-label', `查看${tile.name}牌面`);
  const img = document.createElement('img');
  img.src = `assets/tiles/${tile.id}.png?v=1.5.0`;
  img.alt = tile.name;
  img.width = 256; img.height = 352;
  img.loading = 'lazy';
  b.append(img);
  if (className === 'tile-item') {
    const label = document.createElement('span');
    label.className = 'tile-label';
    label.textContent = tile.name;
    b.append(label);
  }
  return b;
}

function renderCatalog() {
  catalog.replaceChildren();
  for (const [suit, name, description, index] of groups) {
    if (activeFilter !== 'all' && activeFilter !== suit) continue;
    const tiles = faces.filter(t => t.suit === suit);
    const section = document.createElement('section');
    section.className = 'suit-section';
    section.innerHTML = `<div class="suit-heading"><span class="index">${index}</span><h3>${name}</h3><p>${description}</p><span class="suit-count">${tiles.length} 种 / ${tiles.reduce((n,t)=>n+t.copies,0)} 张</span></div><div class="tile-grid"></div>`;
    section.querySelector('.tile-grid').append(...tiles.map(t => tileButton(t)));
    catalog.append(section);
  }
}

function showTile(id) {
  const tile = byId.get(id);
  if (!tile) return;
  activeTile = manifest.tiles.indexOf(tile);
  const img = document.querySelector('#dialog-image');
  img.src = `assets/tiles/${id}.png?v=1.5.0`; img.alt = tile.name;
  document.querySelector('#dialog-title').textContent = tile.name;
  document.querySelector('#dialog-suit').textContent = tile.suit === 'back' ? '统一牌背' : groups.find(g=>g[0] === tile.suit)[1];
  document.querySelector('#dialog-description').textContent = tile.description;
  document.querySelector('#dialog-count').textContent = tile.suit === 'back' ? '144 张共用' : `每副 ${tile.copies} 张`;
  document.querySelector('#dialog-index').textContent = `${String(activeTile+1).padStart(2,'0')} / 43`;
  for (const ext of ['png','svg']) {
    const a = document.querySelector(`#download-${ext}`);
    a.href = `assets/tiles/${id}.${ext}?v=1.5.0`;
    a.download = `${id}.${ext}`;
  }
  if (!dialog.open) dialog.showModal();
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-tile]');
  if (button) showTile(button.dataset.tile);
});
document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => {
  activeFilter = button.dataset.filter;
  document.querySelectorAll('[data-filter]').forEach(b => {
    const selected = b === button;
    b.classList.toggle('active', selected);
    b.setAttribute('aria-pressed', String(selected));
  });
  renderCatalog();
}));
const sizeSlider = document.querySelector('#tile-size');
if (innerWidth < 760) sizeSlider.value = '88';
function setSize() {
  document.documentElement.style.setProperty('--tile-size', `${sizeSlider.value}px`);
  document.querySelector('#size-output').textContent = sizeSlider.value;
}
sizeSlider.addEventListener('input',setSize); setSize();

function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const random = new Uint32Array(1);
    crypto.getRandomValues(random);
    const j = random[0] % (i+1);
    [result[i],result[j]]=[result[j],result[i]];
  }
  return result;
}
function renderHand() {
  const flipped = document.querySelector('#flip-hand').checked;
  const host = document.querySelector('#hand');
  host.replaceChildren();
  hand.forEach((tile,index) => {
    const button = tileButton(flipped ? byId.get('back') : tile,'hand-tile');
    if (index === 13) button.classList.add('drawn');
    host.append(button);
  });
  document.querySelector('#table-note').textContent = flipped ? '统一牌背 · 隐藏牌面' : '13 张手牌 + 1 张摸牌';
}
function deal() {
  const deck = faces.filter(t => t.suit !== 'flowers').flatMap(t => Array(t.copies).fill(t));
  const dealt = shuffle(deck).slice(0,14);
  const drawn = dealt.pop();
  hand = [...dealt.sort((a,b) => faces.indexOf(a)-faces.indexOf(b)), drawn];
  renderHand();
}
document.querySelector('#deal').addEventListener('click',deal);
document.querySelector('#flip-hand').addEventListener('change',renderHand);
document.querySelector('.dialog-close').addEventListener('click',()=>dialog.close());
dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
function navigateTile(direction) { showTile(manifest.tiles[(activeTile+direction+manifest.tiles.length)%manifest.tiles.length].id); }
document.querySelector('#previous-tile').addEventListener('click',()=>navigateTile(-1));
document.querySelector('#next-tile').addEventListener('click',()=>navigateTile(1));
document.addEventListener('keydown',event=>{if(!dialog.open)return;if(event.key==='ArrowLeft')navigateTile(-1);if(event.key==='ArrowRight')navigateTile(1);});
renderCatalog(); deal();
