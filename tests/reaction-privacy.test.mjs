import test from 'node:test';
import assert from 'node:assert/strict';
import Majiang from '@kobalab/majiang-core';
import {RoomStore} from '../server/rooms.mjs';
import {compactCodes} from '../game/tiles.js';

function setup(mode){
  const store=new RoomStore({now:()=>10000}),{room}=store.create('出牌者',mode);
  for(let i=1;i<4;i++){store.join(room.code,'玩家'+i);store.command(room.code,i,{type:'ready',ready:true});}
  store.command(room.code,0,{type:'start'});const g=room.engine;
  if(mode==='riichi'){
    const m=g.game._model;m.player_id=[0,1,2,3];m.lunban=0;g.game._status='zimo';g.game._reply=[];g.game._diyizimo=false;
    m.shoupai=['m123456p123s789z12','m147p147s147z2255','m258p258s258z2245','m147p147s147z4466'].map(s=>Majiang.Shoupai.fromString(s));
  }else{
    let id=0;const hand=s=>compactCodes(s).map(code=>({id:`reaction-${id++}`,code}));
    g.phase='playing';g.turn=0;g.players.forEach((p,i)=>{p.hand=hand(i===0?'m124789p12457899':i<3?'m124789p1255789':'m124789p124789s1');p.melds=[];p.missing='s';p.drawnId=null;p.kongChain=[];});
    g.wall=hand('m6789');
  }
  const tile=mode==='riichi'?'z2':'p5',option=g.options(0).find(o=>o.kind==='discard'&&o.tile.startsWith(tile));assert(option);
  store.command(room.code,0,{type:'action',decision:g.decisionKey,choice:option.id});assert.equal(g.phase,'reaction');
  return {store,room,g};
}

for(const mode of ['sichuan','riichi','mcr'])test(`${mode}: 响应倒计时和选择只发给本人，旁观座位及已选择过的座位不暴露响应阶段`,async()=>{
  const {store,room,g}=setup(mode);
  try{
    for(const seat of [1,2]){
      const view=store.public(room,seat);assert.equal(view.game.phase,'reaction');assert.equal(view.deadline,25000);
      assert(view.game.options.some(o=>o.kind==='pong'));assert.equal(view.game.players[seat].hand.length,13);
    }
    for(const seat of [0,3]){
      const view=store.public(room,seat);assert.equal(view.game.phase,'waiting');assert.equal(view.deadline,null);assert.equal(view.game.turn,null);
      assert.deepEqual(view.game.options,[]);for(const p of view.game.players)if(p.seat!==seat)assert.equal(p.hand,null);
    }
    store.command(room.code,1,{type:'action',decision:g.decisionKey,choice:'pass'});
    assert.equal(store.public(room,1).deadline,null);assert.equal(store.public(room,1).game.phase,'waiting');
    assert.equal(store.public(room,2).deadline,25000);assert.equal(g.phase,'reaction');
    const pong=g.options(2).find(o=>o.kind==='pong');assert(pong);
    store.command(room.code,2,{type:'action',decision:g.decisionKey,choice:pong.id});
    for(let seat=0;seat<4;seat++){
      const view=store.public(room,seat);assert.equal(view.game.phase,'playing');assert.equal(view.game.turn,2);assert.equal(view.deadline,70000);
      assert.equal(view.game.players[2].melds.length,1);
      for(const p of view.game.players)if(p.seat===seat)assert(Array.isArray(p.hand));else assert.equal(p.hand,null);
    }
  }finally{await store.close();}
});
