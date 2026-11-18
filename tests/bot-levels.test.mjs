import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {RoomStore} from '../server/rooms.mjs';
import {createEngine,normalizeSettings} from '../server/engines.mjs';
import {chooseBotAction} from '../server/bots.mjs';
import {BotWorkerPool} from '../server/bot-worker-pool.mjs';
import {compactCodes} from '../game/tiles.js';

const levels=['low','medium','high'];
function sichuan(text){
  const g=createEngine('sichuan',{});g.phase='playing';g.turn=0;g.wall.length=30;
  g.players.forEach(p=>p.missing='s');
  g.players[0].hand=compactCodes(text).map((code,i)=>({code,id:`tile-${i}`}));
  return g.view(0);
}
const chosenCode=(v,level)=>v.options.find(o=>o.id===chooseBotAction(v,0,level).choice).tile;

test('三级有实际策略差异：低级按局部搭配，中级计算进张，高级兼顾清一色价值',()=>{
  const basic=sichuan('m123456p34566889');
  assert.equal(chosenCode(basic,'low'),'m1');
  assert.equal(chosenCode(basic,'medium'),'p9');
  const valuable=sichuan('m25p134456678899');
  assert.equal(chosenCode(valuable,'medium'),'p4');
  assert.equal(chosenCode(valuable,'high'),'m2');
  assert.throws(()=>chooseBotAction(basic,0,'impossible'),/难度/);
});

test('开房默认中级，只有房主可在开局前改难度；改动后其他真人重新准备',()=>{
  const store=new RoomStore();
  try{
    for(const mode of ['riichi','sichuan','mcr']){
      assert.equal(normalizeSettings(mode).botLevel,'medium');
      assert.throws(()=>normalizeSettings(mode,{botLevel:'expert'}),/难度/);
      const {room}=store.create('房主',mode,{botLevel:'low'});store.join(room.code,'奶友');
      store.command(room.code,1,{type:'ready',ready:true});
      assert.throws(()=>store.command(room.code,1,{type:'bot-level',level:'high'}),/房主/);
      store.command(room.code,0,{type:'bot-level',level:'high'});
      assert.equal(store.public(room,1).settings.botLevel,'high');assert.equal(room.players[1].ready,false);
      assert.throws(()=>store.command(room.code,0,{type:'start'}),/准备/);
      store.command(room.code,1,{type:'ready',ready:true});store.command(room.code,0,{type:'start'});
      assert.equal(room.players.filter(p=>p.bot).length,2);
      assert.throws(()=>store.command(room.code,0,{type:'bot-level',level:'low'}),/开局前/);
    }
  }finally{store.close();}
});

test('难度持久保存；旧存档维持原有高级策略，重开仍保留所选难度',()=>{
  const dir=mkdtempSync(join(tmpdir(),'nai-levels-'));let store=new RoomStore({dataDir:dir});
  try{
    const selected=store.create('新房间','sichuan',{botLevel:'low'}),legacy=store.create('旧房间','riichi');
    const path=join(dir,'rooms.json'),data=JSON.parse(readFileSync(path));delete data.rooms.find(r=>r.code===legacy.room.code).settings.botLevel;writeFileSync(path,JSON.stringify(data));
    store.close();store=new RoomStore({dataDir:dir});
    assert.equal(store.rooms.get(legacy.room.code).settings.botLevel,'high');
    const {room}=store.resume(selected.room.code,selected.token);assert.equal(room.settings.botLevel,'low');
    store.command(room.code,0,{type:'start'});room.engine.phase='finished';store.command(room.code,0,{type:'rematch'});
    assert.equal(room.settings.botLevel,'low');
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});

test('工作线程收到难度；三级都只从当前座位合法选项中选择',async()=>{
  const pool=new BotWorkerPool(),v=sichuan('m123456p34566889');
  try{for(const level of levels)assert.deepEqual(await pool.request(v,0,level),chooseBotAction(v,0,level));}
  finally{pool.close();}
});

test('房间补位机器人执行所选策略，不只在界面显示难度',()=>{
  for(const level of ['low','medium']){
    let now=1000;const store=new RoomStore({now:()=>now,botThinkMs:10});
    try{
      const {room}=store.create('房主','sichuan',{botLevel:level});store.command(room.code,0,{type:'start'});
      const g=room.engine;g.phase='playing';g.turn=1;g.epoch++;
      g.players.forEach(p=>p.missing='s');g.players[1].hand=compactCodes('m123456p34566889').map((code,i)=>({code,id:'bot-'+i}));
      store.mark(room);now+=11;store.tick();
      assert.equal(g.players[1].river.at(-1).code,level==='low'?'m1':'p9');
    }finally{store.close();}
  }
});

for(const mode of ['sichuan','riichi','mcr'])for(const level of levels)test(`${mode} ${level}: 完整对局合法、私有视图不变、计分守恒`,{timeout:30000},()=>{
  const g=createEngine(mode,{length:'east',rounds:4});let steps=0;
  while(g.phase!=='finished'&&steps++<3000){
    const seat=[0,1,2,3].find(s=>g.options(s).length);assert.notEqual(seat,undefined);
    const view=g.view(seat),before=JSON.stringify(view),action=chooseBotAction(view,seat,level);
    assert(view.options.some(o=>o.id===action.choice));assert.equal(JSON.stringify(view),before);
    for(const p of view.players)if(p.seat!==seat&&!p.revealed)assert.equal(p.hand,null);
    g.action(seat,action);
  }
  assert.equal(g.phase,'finished');
  assert.equal(g.view(0).players.reduce((sum,p)=>sum+p.score,0),mode==='riichi'?100000:0);
});
