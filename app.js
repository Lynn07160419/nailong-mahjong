const manifest = await fetch('assets/tiles/manifest.json?v=1.5.0', {cache:'no-cache'}).then(r => {
  if (!r.ok) throw new Error('牌面没能加载，请刷新后重试');
  return r.json();
});
const faces = manifest.tiles.filter(t => t.suit !== 'back');
const groups = [
  ['dots', '筒子', '几个圆点，就是几筒。', '01'],
  ['bamboo', '条子', '一条叫“幺鸡”，其他条子数竹节。', '02'],
  ['wan', '万子', '万，也是“汪”。看奶狗头上的数字认几万。', '03'],
  ['honors', '字牌', '上北下南，左西右东；立正就是中。', '04'],
  ['flowers', '花牌', '梅兰菊竹，春夏秋冬。', '05']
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

function tileHelp(tile) {
  if(tile.suit==='dots')return tile.rank===1?'一只圆眼睛是一筒，也叫一饼。':[5,9].includes(tile.rank)?`数一数圆点，一共 ${tile.rank} 个；中间的奶蛋也算一个。`:`${tile.rank} 只圆眼睛就是${tile.name}，也叫${tile.alias}。`;
  if(tile.suit==='bamboo')return tile.rank===1?'一条也叫“幺鸡”。看到这只奶鸡，就记住它是一条。':`${tile.rank} 根奶鼠竹节就是${tile.name}。${tile.allBlackEligible?'这张可以用来凑黑一色。':''}`;
  if(tile.suit==='wan')return `“万”和“汪”谐音，就让奶狗来当万子。头上的“${tile.name[0]}”，告诉你这是${tile.name}。`;
  if(tile.suit==='honors')return ({'honor-east':'左西右东，往右伸手的是东风。','honor-west':'左西右东，往左伸手的是西风。','honor-south':'上北下南，弯腰捧腹大笑的是南风。','honor-north':'上北下南，仰头大笑的是北风。','honor-red':'站得笔直就是“中”，这只立正的奶娃是红中。','honor-white':'中间留白的这一张是白板。','honor-green':'黑色的“发”字是发财，可以和二、三、四、六、八条凑成黑一色。'})[tile.id]+'日麻和国标使用这张牌，川麻不用。';
  if(tile.suit==='flowers')return `${tile.name}是花牌，只在国标使用。摸到后要补花，不用它来凑顺子或刻子。`;
  return '每张牌都用相同的牌背，对手看不到你手里的牌。';
}

function showTile(id) {
  const tile = byId.get(id);
  if (!tile) return;
  activeTile = manifest.tiles.indexOf(tile);
  const img = document.querySelector('#dialog-image');
  img.src = `assets/tiles/${id}.png?v=1.5.0`; img.alt = tile.name;
  document.querySelector('#dialog-title').textContent = tile.name;
  document.querySelector('#dialog-suit').textContent = tile.suit === 'back' ? '统一牌背' : groups.find(g=>g[0] === tile.suit)[1];
  document.querySelector('#dialog-description').textContent = tileHelp(tile);
  document.querySelector('#dialog-count').textContent = tile.suit === 'back' ? '144 张共用' : `每副 ${tile.copies} 张`;
  document.querySelector('#dialog-index').textContent = `${String(activeTile+1).padStart(2,'0')} / 43`;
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
  document.querySelector('#table-note').textContent = flipped ? '翻到背面了，再点开关看正面' : '13 张手牌，右边是刚摸的牌';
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
