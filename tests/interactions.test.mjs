import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import WebSocket from 'ws';
import Majiang from '@kobalab/majiang-core';
import {RiichiGame} from '../server/riichi.mjs';
import {RoomStore} from '../server/rooms.mjs';
import {createMahjongServer} from '../server/index.mjs';
import {tileOption,HandOrder,winningGroups} from '../game/hand.js';
import {newCalls} from '../game/notices.js';
import {compactCodes} from '../game/tiles.js';

const hand=text=>compactCodes(text).map((code,i)=>({id:String(i),code}));
test('立直：每个合法弃牌都对应可点击的实体牌，手切和摸切各自精确发送',()=>{
  for(const text of ['m123p456s234678z12','m123456p123s789z12','m111234567p234z11']){
    for(const declare of [false,true]){
      const game=new RiichiGame({length:'east'}),g=game.game,m=g._model,seat=m.player_id[m.lunban];
      m.shoupai[m.lunban]=Majiang.Shoupai.fromString(text);
      const view=game.view(seat),tiles=view.players[seat].hand,choices=view.options.filter(o=>o.kind==='riichi');assert(choices.length);
      for(const choice of choices)assert(tiles.some(t=>tileOption(view.options,t,'riichi')?.id===choice.id),choice.id);
      const tile=tiles.find(t=>tileOption(view.options,t,'riichi'));
      const option=tileOption(view.options,tile,declare?'riichi':'discard');
      game.action(seat,{decision:view.decision,choice:option.id});
      assert.equal(m.he[m.player_id.indexOf(seat)]._pai.at(-1).includes('*'),declare);
      assert.equal(Boolean(m.shoupai[m.player_id.indexOf(seat)].lizhi),declare);
      assert.equal(game.view(seat).history.at(-1).call,declare?'立直':null);
    }
  }
});
test('手动理牌只改变本地顺序，摸牌与服务器索引变化后保留顺序且不丢重张',()=>{
  const order=new HandOrder(),initial=hand('m112p345');order.reconcile(initial);order.swap('0','5');
  assert.deepEqual(order.tiles.map(t=>t.code),['p5','m1','m2','p3','p4','m1']);
  const next=hand('m112p35');next.push({id:'5:m1',code:'m1',drawn:true});order.reconcile(next);
  assert.equal(order.tiles[0].code,'p5');assert.equal(order.tiles.at(-1).drawn,true);
  assert.deepEqual(order.tiles.map(t=>t.id).sort(),next.map(t=>t.id).sort());
  assert.equal(order.tiles.filter(t=>t.code==='m1').length,3);
  order.sort(next);assert.deepEqual(order.tiles,next);assert.equal(order.manual,false);
});
test('胡牌排成合法面子与将牌，七对、龙七对、国士及副露后手牌均不丢牌',()=>{
  for(const [text,settings,expected] of [
    ['m123456p777s234z11',{},[3,3,3,3,2]],
    ['m112233p445566s77',{sevenPairs:true},[2,2,2,2,2,2,2]],
    ['m111122p334455s66',{sevenPairs:true},[2,2,2,2,2,2,2]],
    ['m19p19s19z12345677',{},[12,2]],
    ['m123p777s11',{},[3,3,2]],
  ]){
    const tiles=hand(text),groups=winningGroups(tiles,settings);
    assert.deepEqual(groups.map(g=>g.tiles.length),expected);
    assert.deepEqual(groups.flatMap(g=>g.tiles).map(t=>t.id).sort(),tiles.map(t=>t.id).sort());
  }
});
test('选座仅允许空位，房主、重连身份和准备状态跟随本人，开局后禁止换座',()=>{
  const store=new RoomStore(),host=store.create('房主','sichuan'),guest=store.join(host.room.code,'朋友');
  store.command(host.room.code,0,{type:'ready',ready:true});
  store.command(host.room.code,0,{type:'seat',seat:3});
  assert.equal(host.room.host,3);assert.equal(host.room.players[3].ready,false);assert.equal(host.room.players[0],null);
  assert.equal(store.resume(host.room.code,host.token).seat,3);
  assert.throws(()=>store.command(host.room.code,guest.seat,{type:'seat',seat:3}),/已经有人/);
  for(const seat of [4,-1,1.5,'0'])assert.throws(()=>store.command(host.room.code,3,{type:'seat',seat}));
  store.command(host.room.code,3,{type:'ready',ready:true});store.command(host.room.code,guest.seat,{type:'ready',ready:true});store.command(host.room.code,3,{type:'start'});
  assert.throws(()=>store.command(host.room.code,3,{type:'seat',seat:0}),/开局前/);
});
test('WebSocket 换座后操作和断线重连都绑定新座位，其他人不能占用',async()=>{
  const app=createMahjongServer({dataDir:null});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
  let socket;let seq=0;
  try{
    socket=new WebSocket(`ws://127.0.0.1:${app.server.address().port}/ws`);await once(socket,'open');
    const messages=[],waiters=[];socket.on('message',raw=>{const m=JSON.parse(raw);messages.push(m);for(const w of [...waiters])if(w.p(m)){waiters.splice(waiters.indexOf(w),1);w.r(m);}});
    const next=p=>new Promise(r=>waiters.push({p,r}));
    const request=async data=>{const requestId=++seq,ack=next(m=>(m.type==='ack'||m.type==='error')&&m.requestId===requestId);socket.send(JSON.stringify({...data,requestId}));const m=await ack;assert.equal(m.type,'ack',m.message);return m;};
    await request({type:'create',nickname:'换座验收',mode:'sichuan'});
    const session=messages.find(m=>m.type==='session');
    const moved=next(m=>m.type==='state'&&m.room.you===2);await request({type:'seat',seat:2});assert.equal((await moved).room.host,2);
    await request({type:'ready',ready:true});await request({type:'start'});
    const room=app.store.rooms.get(session.code);assert.equal(room.players[2].name,'换座验收');assert(room.players[0].bot);
    assert.equal(app.store.resume(session.code,session.token).seat,2);
  }finally{socket?.terminate();await app.close();}
});
test('动作提示按递增编号去重，首次连接不重播旧提示，滚动历史也不漏新动作',()=>{
  const history=[{id:1,call:'吃'},{id:2,call:null},{id:3,call:'碰'}];
  assert.deepEqual(newCalls(history,null),{cursor:3,calls:[]});
  assert.deepEqual(newCalls(history,1).calls,[history[2]]);assert.deepEqual(newCalls(history,3).calls,[]);
  assert.deepEqual(newCalls([{id:28,call:'暗杠'},{id:29,call:'胡'}],27).calls.map(x=>x.call),['暗杠','胡']);
});
test('日麻服务端区分吃、碰、杠和胡；事件编号在存档恢复后继续递增',()=>{
  const wrapper=new RiichiGame(),g=wrapper.game;
  for(const [type,item,label] of [
    ['fulou',{l:0,m:'m1-23'},'吃'],['fulou',{l:0,m:'p555+'},'碰'],
    ['fulou',{l:0,m:'s2222+'},'杠'],['gang',{l:0,m:'s2222'},'暗杠'],
    ['gang',{l:0,m:'p555+5'},'加杠'],['hule',{l:0,baojia:1},'荣和'],['hule',{l:0,baojia:null},'自摸'],
  ]){g.call_players(type,Array(4).fill({[type]:item}));assert.equal(g.history.at(-1).call,label);}
  const id=g.history.at(-1).id,restored=new RiichiGame({saved:wrapper.export()});
  restored.game.call_players('fulou',Array(4).fill({fulou:{l:1,m:'p555+'}}));assert.equal(restored.game.history.at(-1).id,id+1);
});
