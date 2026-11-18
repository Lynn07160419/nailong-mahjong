import test from 'node:test';
import assert from 'node:assert/strict';
import {RoomStore} from '../server/rooms.mjs';
import {SichuanGame} from '../server/sichuan.mjs';

function table(humans=2){
  let now=1000;const store=new RoomStore({now:()=>now,botThinkMs:900,offlineMs:8000,turnMs:60000,responseMs:15000});
  const host=store.create('房主','sichuan'),code=host.room.code;
  for(let i=1;i<humans;i++){store.join(code,'朋友'+i);store.command(code,i,{type:'ready',ready:true});}
  store.command(code,0,{type:'start'});
  return {store,room:host.room,code,advance:ms=>{now+=ms;return store.tick();},close:()=>store.close()};
}

test('托管：开启后由机器人代打，手动操作即取消', ()=>{
  const t=table(2);
  try{
    assert.equal(t.store.public(t.room,0).players[0].auto,false);
    t.store.command(t.code,0,{type:'auto',enabled:true});
    assert.equal(t.store.public(t.room,1).players[0].auto,true);
    t.advance(1000);
    assert(t.room.engine.players[0].exchange,'托管座位已自动换三张');
    assert.equal(t.room.engine.players[1].exchange,null,'未托管的真人不受影响');
    const hand=t.room.engine.players[1].hand,suit=['m','p','s'].find(s=>hand.filter(x=>x.code[0]===s).length>=3);
    t.store.command(t.code,1,{type:'auto',enabled:true});
    t.store.command(t.code,1,{type:'action',decision:t.room.engine.decisionKey,choice:'exchange',tiles:hand.filter(x=>x.code[0]===suit).slice(0,3).map(x=>x.id)});
    assert.equal(t.room.players[1].auto,false,'手动操作取消托管');
  }finally{t.close();}
});

test('离线真人 8 秒后由机器人代打，在线真人不被代打；连续两次超时进入托管', ()=>{
  const t=table(2);
  try{
    t.store.disconnect(t.code,1);
    t.advance(2000);assert.equal(t.room.engine.players[1].exchange,null,'宽限期内不代打');
    t.advance(7000);assert(t.room.engine.players[1].exchange,'宽限期后代打');
    assert.equal(t.room.engine.players[0].exchange,null);
    assert.equal(t.room.players[1].auto,false,'离线代打不改托管开关');
    t.advance(60000);assert.equal(t.room.players[0].timeouts,1);assert.equal(t.room.players[0].auto,false);
    t.advance(61000);assert.equal(t.room.players[0].auto,true,'第二次超时自动托管');
  }finally{t.close();}
});

test('房间满 64 个时回收最久无人在线的房间，都有人在线或刚离线则仍提示已满', ()=>{
  let now=1000;const store=new RoomStore({now:()=>now});
  try{
    const rooms=Array.from({length:64},(_,i)=>{now+=1000;return store.create('奶友'+i,'sichuan').room;});
    assert.throws(()=>store.create('第65位','sichuan'),/已满/);
    store.disconnect(rooms[5].code,0);store.disconnect(rooms[9].code,0);
    now+=300000;assert.throws(()=>store.create('第65位','sichuan'),/已满/,'离线不到 10 分钟不回收');
    now+=400000;const made=store.create('第65位','sichuan');
    assert.equal(store.rooms.size,64);assert(!store.rooms.has(rooms[5].code),'回收最久没活动的离线房间');assert(store.rooms.has(rooms[9].code));assert(store.rooms.has(made.room.code));
  }finally{store.close();}
});

test('换三张超时：换出够三张的最短花色，不拆最长的一门', ()=>{
  const g=new SichuanGame({rounds:4}),p=g.players.find(q=>q.hand.length===13);
  const codes=['m1','m2','m3','m4','m5','m6','m7','p1','p2','p3','s1','s2','s9'];
  p.hand=codes.map((code,i)=>({id:`t${i}`,code}));
  g.timeout();
  assert.deepEqual(p.exchange.toSorted(),['t7','t8','t9']);
});
