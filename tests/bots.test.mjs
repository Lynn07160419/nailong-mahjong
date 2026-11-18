import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Majiang from '@kobalab/majiang-core';
import {RoomStore} from '../server/rooms.mjs';
import {chooseBotAction} from '../server/bots.mjs';
import {SichuanGame} from '../server/sichuan.mjs';
import {RiichiGame} from '../server/riichi.mjs';

test('1–3 位真人开局补齐机器人；其他人未准备、离线及非房主不能开局，房主开局即视为准备',()=>{
  for(const count of [1,2,3,4]){
    const store=new RoomStore(),host=store.create('房主','sichuan'),code=host.room.code;
    for(let i=1;i<count;i++)store.join(code,'朋友'+i);
    // The host pressing start counts as ready; only the other seated players must be ready.
    if(count>1)assert.throws(()=>store.command(code,0,{type:'start'}));
    for(let i=1;i<count;i++)store.command(code,i,{type:'ready',ready:true});
    if(count>1){
      assert.throws(()=>store.command(code,1,{type:'start'}));
      store.disconnect(code,1);assert.throws(()=>store.command(code,0,{type:'start'}));
      store.resume(code,host.room.players[1].token);
    }
    store.command(code,0,{type:'start'});
    assert.equal(host.room.players.filter(p=>p.bot).length,4-count);
    assert.equal(store.public(host.room,0).players.filter(p=>p.bot).length,4-count);
    for(let i=count;i<4;i++)assert.throws(()=>store.command(code,i,{type:'action',choice:'exchange'}),/机器人/);
    assert.throws(()=>store.join(code,'后来者'));
  }
});

test('机器人有短暂思考时间；全部真人离线时暂停，存档重连后恢复',()=>{
  const dir=mkdtempSync(join(tmpdir(),'nai-bots-'));let now=1000;
  try{
    const store=new RoomStore({dataDir:dir,now:()=>now,botThinkMs:900});
    const host=store.create('单人','sichuan'),room=host.room;
    store.command(room.code,0,{type:'ready',ready:true});store.command(room.code,0,{type:'start'});
    assert.deepEqual(store.tick(),[]);now+=901;store.tick();
    assert(room.engine.players.slice(1).every(p=>p.exchange?.length===3));
    assert.equal(room.engine.players[0].exchange,null);
    store.disconnect(room.code,0);const paused=JSON.stringify(room.engine.export());
    now+=600000;assert.deepEqual(store.tick(),[]);assert.equal(JSON.stringify(room.engine.export()),paused);
    const restored=new RoomStore({dataDir:dir,now:()=>now});
    assert(restored.rooms.get(room.code).players.slice(1).every(p=>p.bot&&p.online));
    assert.throws(()=>restored.resume(room.code,null));
    const resumed=restored.resume(room.code,host.token);assert.deepEqual(resumed.room.engine.export(),room.engine.export());assert(resumed.room.deadline>now);
    restored.disconnect(room.code,0);now+=86400001;restored.tick();assert.equal(restored.rooms.size,0);
    assert.equal(JSON.parse(readFileSync(join(dir,'rooms.json'))).rooms.length,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('旧存档兼容；再开一场腾出机器人座位，最后一位真人退出删除房间',()=>{
  const dir=mkdtempSync(join(tmpdir(),'nai-legacy-'));
  try{
    const original=new RoomStore({dataDir:dir}),host=original.create('旧房主','sichuan');
    const file=join(dir,'rooms.json'),data=JSON.parse(readFileSync(file));
    delete data.rooms[0].players[0].bot;writeFileSync(file,JSON.stringify(data));
    const store=new RoomStore({dataDir:dir}),{room}=store.resume(host.room.code,host.token);
    store.command(room.code,0,{type:'ready',ready:true});store.command(room.code,0,{type:'start'});
    room.engine.phase='finished';store.command(room.code,0,{type:'rematch'});
    assert.equal(room.players.filter(Boolean).length,1);assert.equal(room.players[0].ready,false);
    const guest=store.join(room.code,'真人朋友');assert.equal(guest.seat,1);
    store.command(room.code,1,{type:'leave'});store.command(room.code,0,{type:'ready',ready:true});store.command(room.code,0,{type:'start'});
    room.engine.phase='finished';store.command(room.code,0,{type:'leave'});assert.equal(store.rooms.size,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('机器人优先合法胡牌；弃孤张保留完成的面子，输入只需自己的私有视图',()=>{
  const g=new RiichiGame({length:'east'}),m=g.game._model,seat=m.player_id[m.lunban];
  m.shoupai[m.lunban]=Majiang.Shoupai.fromString('m123456p123s789z11');
  assert.equal(chooseBotAction(g.view(seat),seat).choice,'tsumo');
  m.shoupai[m.lunban]=Majiang.Shoupai.fromString('m123456p123s789z12');
  const view=g.view(seat),before=JSON.stringify(view),action=chooseBotAction(view,seat);
  assert.match(action.choice,/^(discard|riichi):z[12]/);assert.equal(JSON.stringify(view),before);
  assert(view.players.filter(p=>p.seat!==seat).every(p=>p.hand===null));
});

test('川麻每笔自动计分可还原本局增减，恢复存档后仍然一致',()=>{
  let g=new SichuanGame({rounds:4}),rounds=0,steps=0;
  while(g.phase!=='finished'&&steps++<2000){
    const seat=g.players.findIndex(p=>g.options(p.seat).length);
    g.action(seat,chooseBotAction(g.view(seat),seat));
    if(steps%37===0)g=new SichuanGame({saved:g.export()});
    if(g.phase==='settlement'&&!g.summary.ready.some(Boolean)){
      const delta=[0,0,0,0];for(const p of g.summary.details){delta[p.from]-=p.amount;delta[p.to]+=p.amount;assert(p.reason);}
      assert.deepEqual(delta,g.summary.deltas);rounds++;
    }
  }
  assert.equal(g.phase,'finished');assert.equal(rounds,4);
});

test('日麻结算输出真实番符、点数及胡牌者，点数变化守恒',()=>{
  const g=new RiichiGame({length:'east'}),m=g.game._model,seat=m.player_id[m.lunban];
  g.game._diyizimo=false;
  m.shoupai[m.lunban]=Majiang.Shoupai.fromString('m123456p123s789z11');
  g.action(seat,{decision:g.decisionKey,choice:'tsumo'});
  const view=g.view(seat),score=view.summary.scoring;
  assert.equal(view.phase,'settlement');assert.equal(score.winner,seat);assert.equal(score.from,null);
  assert(score.fan>0&&score.fu>0&&score.points>0);
  assert.equal(view.summary.deltas.reduce((a,b)=>a+b,0),0);
  assert.equal(view.summary.deltas[seat],score.points);
});
