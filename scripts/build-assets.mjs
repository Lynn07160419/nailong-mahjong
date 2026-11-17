import sharp from 'sharp';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const assetRoot = resolve(root, 'assets');
const tileRoot = resolve(assetRoot, 'tiles');
const spriteRoot = resolve(assetRoot, 'sprites');
await mkdir(tileRoot, {recursive:true});
await mkdir(spriteRoot, {recursive:true});
const W = 256, H = 352;
const sprites = {};
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));

// The AI supplies the body-shaped glyphs; positions and counts are deterministic.
async function sliceAtlas(name, columns, rows, ids, rowCuts={}) {
  const file = resolve(assetRoot, `generated/${name}-atlas.png`);
  const {width, height} = await sharp(file).metadata();
  for (let i=0; i<ids.length; i++) {
    if(!ids[i]) continue;
    const column = i % columns, row = Math.floor(i / columns);
    const cuts=rowCuts[row]||Array.from({length:columns+1},(_,j)=>j/columns);
    const left = Math.round(cuts[column]*width), top = Math.round(row*height/rows);
    const box = {left,top,width:Math.round(cuts[column+1]*width)-left,height:Math.round((row+1)*height/rows)-top};
    const {data,info} = await sharp(file).extract(box).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    // Crop to the visible sprite, ignoring near-transparent padding only.
    let x0=info.width,y0=info.height,x1=0,y1=0;
    for(let y=0;y<info.height;y++) for(let x=0;x<info.width;x++) {
      if(data[(y*info.width+x)*4+3] < 175) continue;
      x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);
    }
    if(x1<=x0||y1<=y0) throw new Error(`Empty sprite ${ids[i]}`);
    x0=Math.max(0,x0-3);y0=Math.max(0,y0-3);x1=Math.min(info.width-1,x1+3);y1=Math.min(info.height-1,y1+3);
    const image=await sharp(file).extract({left:left+x0,top:top+y0,width:x1-x0+1,height:y1-y0+1}).png().toBuffer();
    await writeFile(resolve(spriteRoot,`${ids[i]}.png`),image);
    sprites[ids[i]]={data:`data:image/png;base64,${image.toString('base64')}`,width:x1-x0+1,height:y1-y0+1};
  }
}

await sliceAtlas('glyphs',4,4,['one','two','three','four','five','six','seven','eight','nine','wan','east','south','west','north','red','green']);
await sliceAtlas('motifs',3,2,['eye','egg','bamboo','mouse','white','emblem']);
await sliceAtlas('flowers',4,2,['plum','orchid','chrysanthemum','plant-bamboo','spring','summer','autumn','winter']);
// Cut inside the actual transparent gutters so wide neighboring glyphs stay intact.
await sliceAtlas('charcoal-glyphs',4,4,['one-charcoal','two-charcoal','three-charcoal','four-charcoal','five-charcoal','six-charcoal','seven-charcoal','eight-charcoal','nine-charcoal',null,'east-charcoal','south-charcoal','west-charcoal','north-charcoal','red-charcoal','green-charcoal'],{1:[0,.25,.5,.735,1],3:[0,.25,.5,.735,1]});
await sliceAtlas('charcoal-motifs',3,2,[null,null,'bamboo-charcoal',null,'white-charcoal',null]);
await sliceAtlas('east-west-poses',2,1,['west-pose','east-pose']);
await sliceAtlas('south-north-poses',2,1,['south-pose','north-pose']);

async function standaloneSprite(id,filename) {
  const file=resolve(assetRoot,`generated/${filename}`);
  const {data,info}=await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  let left=info.width,top=info.height,right=0,bottom=0;
  for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++){
    if(data[(y*info.width+x)*4+3]<175)continue;
    left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
  }
  left=Math.max(0,left-3);top=Math.max(0,top-3);right=Math.min(info.width-1,right+3);bottom=Math.min(info.height-1,bottom+3);
  const width=right-left+1,height=bottom-top+1;
  const image=await sharp(file).extract({left,top,width,height}).png().toBuffer();
  await writeFile(resolve(spriteRoot,`${id}.png`),image);
  sprites[id]={data:`data:image/png;base64,${image.toString('base64')}`,width,height};
}
await standaloneSprite('red','naiwa-attention.png');
await standaloneSprite('chicken','chicken.png');
await standaloneSprite('dog','naigou.png');

function sprite(id,cx,cy,maxWidth,maxHeight,rotation=0,kind='art') {
  const s=sprites[id]; if(!s) throw new Error(`Unknown sprite ${id}`);
  const ratio=Math.min(maxWidth/s.width,maxHeight/s.height);
  const width=s.width*ratio,height=s.height*ratio;
  return `<image data-part="${kind}" data-sprite="${id}" x="${(cx-width/2).toFixed(2)}" y="${(cy-height/2).toFixed(2)}" width="${width.toFixed(2)}" height="${height.toFixed(2)}" preserveAspectRatio="xMidYMid meet" href="${s.data}"${rotation?` transform="rotate(${rotation} ${cx} ${cy})"`:''}/>`;
}
function text(content,x,y,size,color='#31594b',anchor='start',weight='500') {
  return `<text x="${x}" y="${y}" font-family="PingFang SC,Heiti SC,Arial,sans-serif" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${color}">${esc(content)}</text>`;
}
const palette={dots:'#536d47',bamboo:'#454537',wan:'#a85640',honors:'#48655e',flowers:'#99794d'};
function chrome(tile,art) {
  const color=tile.color||palette[tile.suit];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(tile.name)}"><title>${esc(tile.name)}</title><desc>${esc(tile.description)}</desc><defs><linearGradient id="face" x1="0" y1="0" x2="0.7" y2="1"><stop stop-color="#fffef8"/><stop offset="1" stop-color="#f5f2e6"/></linearGradient><linearGradient id="edge" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#437357"/><stop offset="1" stop-color="#224b3d"/></linearGradient></defs><rect x="4" y="17" width="248" height="328" rx="20" fill="url(#edge)"/><rect x="4" y="10" width="248" height="327" rx="20" fill="#dcdccb"/><rect x="4" y="4" width="248" height="324" rx="20" fill="url(#face)" stroke="#e2decd" stroke-width="1"/><path d="M24 8H232Q247 8 247 23" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="2"/>${text(tile.name,20,35,23,color,'start','600')}${tile.suit==='flowers'?text(tile.rank,231,34,12,color,'end'):''}${art}<path d="M22 327H234" fill="none" stroke="#c5c7b3" stroke-width="1"/><circle cx="128" cy="338" r="1.4" fill="#75916a"/></svg>`;
}
const cn=['一','二','三','四','五','六','七','八','九'];
const numeral=['one','two','three','four','five','six','seven','eight','nine'];
const tiles=[];
async function save(tile,art) {
  const svg=tile.id==='back'?art:chrome(tile,art);
  await writeFile(resolve(tileRoot,`${tile.id}.svg`),svg);
  await sharp(Buffer.from(svg)).resize(W*2,H*2).png().toFile(resolve(tileRoot,`${tile.id}.png`));
  tiles.push({allBlackEligible:false,...tile,corner:tile.name,width:W,height:H,pngWidth:W*2,pngHeight:H*2,files:{svg:`${tile.id}.svg`,png:`${tile.id}.png`}});
}

const dotLayouts={
  1:[[128,178,158]],
  2:[[128,110,84],[128,244,84]],
  3:[[67,90,66],[128,178,66],[189,266,66]],
  4:[[78,112,72],[178,112,72],[78,244,72],[178,244,72]],
  5:[[72,102,65],[184,102,65],[128,178,64],[72,254,65],[184,254,65]],
  6:[[77,88,62],[179,88,62],[77,177,62],[179,177,62],[77,266,62],[179,266,62]],
  7:[[62,76,61],[128,105,61],[194,134,61],[78,207,61],[178,207,61],[78,270,61],[178,270,61]],
  8:[[78,79,56],[178,79,56],[78,145,56],[178,145,56],[78,211,56],[178,211,56],[78,277,56],[178,277,56]],
  9:[[63,89,54],[128,89,54],[193,89,54],[63,178,54],[128,178,54],[193,178,54],[63,267,54],[128,267,54],[193,267,54]]
};
for(let n=1;n<=9;n++) {
  const art=dotLayouts[n].map(([x,y,size],i)=>sprite((n===5&&i===2)||(n===9&&i===4)?'egg':'eye',x,y,size,size,0,'pip')).join('');
  await save({id:`dots-${n}`,name:`${cn[n-1]}筒`,alias:`${cn[n-1]}饼`,suit:'dots',rank:n,copies:4,corner:`${n} 筒`,pipCount:n,description:n===1?'一只奶蛙的绿眼睛，直接成为一筒的同心圆。':n===5?'四只绿眼睛围着一枚奶蛋；奶蛋本身就是中间的第五个圆点。':n===9?'八只奶蛙绿眼睛围着正中央的一枚奶蛋，共同组成九个筒点。':`${n} 只奶蛙绿眼睛组成 ${n} 个筒点，数量与麻将牌面一致。`},art);
}

const bambooLayouts={
  2:[[128,111,55,118,0],[128,250,55,118,0]],
  3:[[128,112,48,132,0],[76,239,48,132,0],[180,239,48,132,0]],
  4:[[77,112,47,118,0],[179,112,47,118,0],[77,246,47,118,0],[179,246,47,118,0]],
  5:[[67,108,42,105,0],[189,108,42,105,0],[128,180,42,105,0],[67,253,42,105,0],[189,253,42,105,0]],
  6:[[63,116,44,110,0],[128,116,44,110,0],[193,116,44,110,0],[63,253,44,110,0],[128,253,44,110,0],[193,253,44,110,0]],
  7:[[128,83,34,83,0],[63,178,34,83,0],[128,178,34,83,0],[193,178,34,83,0],[63,273,34,83,0],[128,273,34,83,0],[193,273,34,83,0]],
  8:[[45,112,40,98,0],[82,112,40,98,34],[174,112,40,98,-34],[211,112,40,98,0],[45,250,40,98,0],[82,250,40,98,146],[174,250,40,98,214],[211,250,40,98,0]],
  9:[[63,90,36,84,0],[128,90,36,84,0],[193,90,36,84,0],[63,181,36,84,0],[128,181,36,84,0],[193,181,36,84,0],[63,272,36,84,0],[128,272,36,84,0],[193,272,36,84,0]]
};
const yellowBambooIndices={5:[2],7:[0],9:[1,4,7]};
const bambooDescriptions={
  1:'用户提供的奶鸡成为一条的鸟形牌符，保留原图红鸡冠、黄身体、黄脚和绿眼睛。',
  2:'两根炭黑奶鼠在牌面中央上下排列，属于黑一色牌种。',
  5:'四根炭黑奶鼠围着中央一根黄身奶鼠，五点式排布对应实牌的中间异色条。',
  6:'六根炭黑奶鼠按真实六条排成三列两行，属于黑一色牌种。',
  7:'上方一根黄身奶鼠，下方六根炭黑奶鼠按三列两行排列，形成 1＋3＋3 的七条。',
  8:'四根一组，上下形成相对的折线；外侧直立，内侧斜向，保留真实八条轮廓。',
  9:'九根奶鼠按三列三行排列，中间整列保留黄色，两侧使用炭黑色。'
};
for(let n=1;n<=9;n++) {
  const allBlackEligible=[2,3,4,6,8].includes(n);
  const art=n===1?sprite('chicken',128,181,199,243,0,'pip'):bambooLayouts[n].map(([x,y,w,h,r],i)=>sprite(yellowBambooIndices[n]?.includes(i)?'bamboo':'bamboo-charcoal',x,y,w,h,r,'pip')).join('');
  await save({id:`bamboo-${n}`,name:`${cn[n-1]}条`,suit:'bamboo',rank:n,copies:4,corner:`${n} 条`,pipCount:n,allBlackEligible,inkFamily:n===1?'original':allBlackEligible?'charcoal':'yellow-charcoal',description:bambooDescriptions[n]||`${n} 根炭黑奶鼠组成条子，保留实牌排布；属于黑一色牌种。`},art);
}
for(let n=1;n<=9;n++) {
  const art=sprite(`${numeral[n-1]}-charcoal`,128,109,163,118)+sprite('dog',128,247,184,142);
  await save({id:`wan-${n}`,name:`${cn[n-1]}万`,suit:'wan',rank:n,copies:4,corner:`${n} 万`,color:'#454537',inkFamily:'yellow-charcoal',description:`上方是奶蛙身体构成的炭黑色“${cn[n-1]}”，下方以用户指定的大笑奶狗代替“万”字，保留垂耳、浅色胸口、深色脚爪和翘尾巴；一至九万共用这枚花色标记。`},art);
}
const honors=[['east','东风','东','#454537'],['south','南风','南','#454537'],['west','西风','西','#454537'],['north','北风','北','#454537'],['red','红中','中','#454537'],['green','发财','发','#454537'],['white','白板','白','#454537']];
for(let i=0;i<honors.length;i++) {
  const [id,name,corner,color]=honors[i];
  const directionalPose=['east','south','west','north'].includes(id);
  const artwork=directionalPose?`${id}-pose`:id==='green'?'green-charcoal':id;
  const descriptions={east:'采用用户参考图下方的奶蛙：朝右伸手对应东风，保留黄身体、浅色肚皮和原图姿势。',south:'奶蛙双手捧腹、身体向前弯腰大笑，以俯身姿势对应南风，牌面不加文字角标。',west:'采用用户参考图上方的奶蛙：朝左伸手对应西风，保留黄身体、浅色肚皮和原图姿势。',north:'奶蛙身体后仰、仰头大笑，以向上姿势对应北风，牌面不加文字角标。',white:'黄色身体围成中空矩形，抱臂成为下边，中央留白。',red:'奶娃正面立正，身体站直、双脚并拢、双臂贴身垂下，直接替代“中”字；保留黄色身体、浅色肚皮、绿环黑瞳和深色手脚，牌面不加文字角标。',green:'“发”由炭黑色奶蛙身体构成，与二、三、四、六、八条共同组成黑一色的六种候选牌。'};
  await save({id:`honor-${id}`,name,suit:'honors',rank:i+1,copies:4,corner:directionalPose?'':corner,color,allBlackEligible:id==='green',inkFamily:directionalPose?'original':id==='green'?'charcoal':'yellow',description:descriptions[id]},sprite(artwork,128,184,directionalPose?211:187,236));
}
const flowers=[
  ['plum','梅','五枚奶蛋向外展开，每一枚蛋都是一片梅花花瓣。'],
  ['orchid','兰','奶蛙长臂变成兰叶，深色手指收在叶尖，奶蛋组成兰花。'],
  ['chrysanthemum','菊','大笑奶蛙的嘴成为花心，拉长的黄身体围成菊花花瓣。'],
  ['plant-bamboo','竹','两只奶鼠的长身体成为竹干，肚皮分节，手指化作竹叶。'],
  ['spring','春','奶蛋自己裂开发芽，奶蛙的绿眼睛长成两片新叶。'],
  ['summer','夏','奶蛙的大笑脸成为太阳，手臂与手指向四周放射。'],
  ['autumn','秋','奶鼠身体和耳朵展开成枫叶，长尾巴自然延伸为叶柄。'],
  ['winter','冬','奶蛋与奶蛙身体伸成奶白色雪花，六只短臂组成冰晶轮廓。']
];
for(let i=0;i<flowers.length;i++) {
  const [id,name,description]=flowers[i];
  await save({id:`flower-${id}`,name,suit:'flowers',rank:i%4+1,copies:1,corner:name,color:i<4?'#a16a4f':'#537c72',description},sprite(id,128,181,201,240));
}
const back=`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="352" viewBox="0 0 256 352" role="img" aria-label="统一牌背"><title>奶蛙与奶蛋牌背</title><defs><linearGradient id="back" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#32624c"/><stop offset="1" stop-color="#153f34"/></linearGradient><pattern id="grain" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M0 12L12 0M-3 3L3-3M9 15L15 9" stroke="#9ca97b" stroke-opacity=".10" stroke-width=".6"/></pattern></defs><rect x="4" y="17" width="248" height="328" rx="20" fill="#142f28"/><rect x="4" y="9" width="248" height="328" rx="20" fill="#547258"/><rect x="4" y="4" width="248" height="324" rx="20" fill="url(#back)"/><rect x="8" y="8" width="240" height="316" rx="16" fill="url(#grain)"/><path d="M23 9H232Q247 9 247 24" stroke="#7f9670" stroke-width="1" fill="none"/>${sprite('emblem',128,166,168,187)}<path d="M96 286h64" stroke="#92a373" stroke-opacity=".7"/><circle cx="128" cy="286" r="3" fill="#c6ba6c"/><circle cx="117" cy="286" r="1.5" fill="#c6ba6c"/><circle cx="139" cy="286" r="1.5" fill="#c6ba6c"/></svg>`;
await save({id:'back',name:'奶家牌背',suit:'back',rank:0,copies:0,description:'奶蛙身体弯成环，怀里嵌着奶蛋。统一深绿牌背，整副 144 张共用。'},back);

const atlasColumns=9,atlasRows=5;
const composites=[];
for(let i=0;i<tiles.length;i++){
  tiles[i].atlas={x:(i%atlasColumns)*W,y:Math.floor(i/atlasColumns)*H,width:W,height:H};
  composites.push({input:await sharp(resolve(tileRoot,`${tiles[i].id}.png`)).resize(W,H).toBuffer(),left:tiles[i].atlas.x,top:tiles[i].atlas.y});
}
await sharp({create:{width:atlasColumns*W,height:atlasRows*H,channels:4,background:'#00000000'}}).composite(composites).png().toFile(resolve(tileRoot,'atlas.png'));
const deck=tiles.filter(t=>t.suit!=='back').flatMap(t=>Array.from({length:t.copies},(_,i)=>({instanceId:`${t.id}-${i+1}`,faceId:t.id,suit:t.suit,rank:t.rank,allBlackEligible:t.allBlackEligible})));
const manifest={name:'奶龙麻将',version:'1.5.0',style:'奶蛙字形与动作 / 哑光黄与脚掌炭黑 / 黑一色',colorSystem:{primary:'#454537',secondary:'#e3c958',patternName:'黑一色',allBlackTileIds:tiles.filter(t=>t.allBlackEligible).map(t=>t.id),description:'黑一色沿用传统绿一色的牌种：二、三、四、六、八条与发财使用炭黑主体；五条中心、七条顶部、九条中列保留黄色。'},tileSize:{width:W,height:H},pngScale:2,faceCount:42,deckSize:144,atlas:{file:'atlas.png',columns:atlasColumns,rows:atlasRows,width:atlasColumns*W,height:atlasRows*H},tiles};
await writeFile(resolve(tileRoot,'manifest.json'),JSON.stringify(manifest,null,2));
await writeFile(resolve(tileRoot,'deck-144.json'),JSON.stringify(deck,null,2));

// Shareable complete contact sheet, independent from the web preview.
const boardW=2200,boardH=2090;
const rows=[['筒子 · 绿眼成饼','dots'],['条子 · 奶鸡与奶鼠','bamboo'],['万子 · 奶狗作万','wan'],['风箭 · 东南西北','honors'],['花牌 · 奶家开花','flowers']];
let board=`<svg xmlns="http://www.w3.org/2000/svg" width="${boardW}" height="${boardH}"><rect width="100%" height="100%" fill="#f4f2e9"/>${text('奶龙麻将',78,104,55,'#173e35','start','600')}${text('42 种牌面  /  144 张成套  /  统一牌背',78,151,19,'#647568')}${text('牌符自己长出了眼睛。',2120,112,24,'#647568','end')}<path d="M78 180H2122" stroke="#c6cdc0"/>`;
for(let r=0;r<rows.length;r++){
  const [label,suit]=rows[r];const top=211+r*362;
  board+=text(label,78,top+23,24,'#173e35');
  const rowTiles=tiles.filter(t=>t.suit===suit);
  if(suit==='honors')rowTiles.push(tiles.find(t=>t.id==='back'));
  for(let i=0;i<rowTiles.length;i++){
    const t=rowTiles[i];const data=await readFile(resolve(tileRoot,`${t.id}.png`));
    const x=78+i*225,y=top+49;
    board+=`<image x="${x}" y="${y}" width="196" height="269.5" href="data:image/png;base64,${data.toString('base64')}"/>${text(t.name,x+98,y+294,14,'#657568','middle')}`;
  }
}
board+=`</svg>`;
await sharp(Buffer.from(board)).png().toFile(resolve(assetRoot,'preview/full-set.png'));
console.log(`Built ${tiles.length} faces/back, ${deck.length} deck entries, ${atlasColumns*W}×${atlasRows*H} atlas.`);
