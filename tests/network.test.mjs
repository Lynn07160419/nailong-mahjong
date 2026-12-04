import test from 'node:test';
import assert from 'node:assert/strict';
import {once,EventEmitter} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import WebSocket from 'ws';
import {createMahjongServer} from '../server/index.mjs';
import {chooseBotAction} from '../server/bots.mjs';

class Client extends EventEmitter {
 constructor(url){super();this.ws=new WebSocket(url);this.sequence=0;this.requests=new Map();this.state=null;this.session=null;
  this.ws.on('message',raw=>{const m=JSON.parse(raw);if(m.type==='state'){this.state=m.room;this.emit('state');}if(m.type==='session')this.session=m;if(m.type==='ack'||m.type==='error'){const waiter=this.requests.get(m.requestId);if(waiter){this.requests.delete(m.requestId);m.type==='error'?waiter.reject(new Error(m.message)):waiter.resolve(m);}}});
 }
 async open(){await once(this.ws,'open');return this;}
 request(message){const requestId=++this.sequence;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Request timed out: '+message.type+' '+(message.choice||''))),4000);this.requests.set(requestId,{resolve:m=>{clearTimeout(timer);resolve(m);},reject:e=>{clearTimeout(timer);reject(e);}});this.ws.send(JSON.stringify({...message,requestId}));});}
 async until(predicate){if(predicate(this.state))return;await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.off('state',listener);reject(new Error('state wait timed out'));},10000);const listener=()=>{if(predicate(this.state)){clearTimeout(timer);this.off('state',listener);resolve();}};this.on('state',listener);});}
 close(){this.ws.terminate();}
}
function choose(state){
 const g=state.game,p=g.players[state.you],options=g.options;
 if(g.phase==='exchange'){
  const suit=['m','p','s'].find(s=>p.hand.filter(t=>t.code[0]===s).length>=3);
  return {choice:'exchange',tiles:p.hand.filter(t=>t.code[0]===suit).slice(0,3).map(t=>t.id)};
 }
 const option=options.find(o=>o.kind==='win')||options.find(o=>o.kind==='pass')||options.filter(o=>o.kind==='discard').at(-1)||options[0];
 return option?{choice:option.id}:null;
}
test('WebSocket 复盘只能由同桌玩家读取已结束的牌局，不向其他连接广播完整手牌',{timeout:15000},async()=>{
 const app=createMahjongServer({dataDir:null,botThinkMs:60000,maxMessages:100000}),clients=[],received=[];
 try{
  app.server.listen(0,'127.0.0.1');await once(app.server,'listening');const url=`ws://127.0.0.1:${app.server.address().port}/ws`;
  for(let i=0;i<3;i++)clients.push(await new Client(url).open());
  await clients[0].request({type:'create',nickname:'看复盘的玩家',mode:'sichuan'});await clients[0].until(s=>s?.code);const code=clients[0].state.code;
  await clients[1].request({type:'join',code,nickname:'同桌'});await clients[1].request({type:'ready',ready:true});await clients[0].request({type:'start'});
  const room=app.store.rooms.get(code),id=room.engine.roundKey;
  await assert.rejects(clients[2].request({type:'replay',id}),/加入房间/);
  await assert.rejects(clients[0].request({type:'replay',id}),/还没打完/);
  let count=0;while(room.engine.phase!=='settlement'&&count++<800)room.engine.timeout();assert.equal(room.engine.phase,'settlement');app.store.mark(room);
  clients[1].ws.on('message',data=>received.push(JSON.parse(data)));
  const answer=await clients[0].request({type:'replay',id});assert(answer.replay.complete);assert.equal(answer.replay.initial.players.length,4);
  await clients[1].until(s=>s?.players[0].reviewing);assert.equal(clients[1].state.deadline,null);
  assert(received.every(m=>!JSON.stringify(m).includes('"initial"')&&!JSON.stringify(m).includes('"changes"')));
  assert.equal(answer.replay.lastState,undefined);assert.equal(answer.replay.wall,undefined);
  await clients[0].request({type:'replay-close'});await clients[1].until(s=>!s.players[0].reviewing);assert(clients[1].state.deadline);
 }finally{for(const c of clients)c.close();await app.close();}
});
for(const mode of ['riichi','sichuan','mcr'])test(`${mode}: WebSocket 退出确认、接管广播与旧会话隔离`,{timeout:15000},async()=>{
 const app=createMahjongServer({dataDir:null,botThinkMs:60000}),clients=[];
 try{
  app.server.listen(0,'127.0.0.1');await once(app.server,'listening');const url=`ws://127.0.0.1:${app.server.address().port}/ws`;
  clients.push(await new Client(url).open(),await new Client(url).open());
  await clients[0].request({type:'create',nickname:'退出验收',mode});await clients[0].until(s=>s?.code);
  const code=clients[0].state.code,token=clients[0].session.token;
  await clients[1].request({type:'join',code,nickname:'留下的奶友'});
  for(const c of clients)await c.request({type:'ready',ready:true});await clients[0].request({type:'start'});
  await assert.rejects(clients[0].request({type:'leave'}),/再次确认/);
  const before=app.store.rooms.get(code).engine.export();
  await clients[0].request({type:'leave',confirmed:true});await clients[1].until(s=>s?.players[0]?.bot);
  assert.equal(clients[1].state.host,1);assert.deepEqual(app.store.rooms.get(code).engine.export(),before);
  await assert.rejects(clients[0].request({type:'action'}),/请先创建或加入/);
  await assert.rejects(clients[0].request({type:'resume',code,token}),/失效/);
  await clients[1].request({type:'leave'});assert(!app.store.rooms.has(code));
 }finally{for(const c of clients)c.close();await app.close();}
});
for(const mode of ['riichi','sichuan','mcr'])test(`${mode}: four real WebSockets play full match, privacy, reconnect, HTTP subpath`,{timeout:45000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'nai-network-')),app=createMahjongServer({dataDir:dir,basePath:'/mahjong',maxMessages:100000}),clients=[];
 try{
  app.server.listen(0,'127.0.0.1');await once(app.server,'listening');const port=app.server.address().port,base=`http://127.0.0.1:${port}/mahjong`;
  assert.equal((await fetch(base+'/')).status,200);assert.equal((await fetch(base+'/game/app.js')).status,200);
  assert.equal((await fetch(base+'/.data/rooms.json')).status,404);assert.equal((await fetch(base+'/server/index.mjs')).status,404);
  for(let i=0;i<4;i++)clients.push(await new Client(`ws://127.0.0.1:${port}/mahjong/ws`).open());
  await clients[0].request({type:'create',nickname:'网络测试甲',mode,settings:{length:'east',rounds:4}});await clients[0].until(s=>s?.code);
  const code=clients[0].state.code;
  for(let i=1;i<4;i++)await clients[i].request({type:'join',code,nickname:`网络测试${i}`});
  for(let i=0;i<4;i++)await clients[i].request({type:'ready',ready:true});
  await assert.rejects(clients[1].request({type:'start'}));await clients[0].request({type:'start'});
  for(const c of clients)await c.until(s=>s?.game);
  for(let i=0;i<4;i++)for(const p of clients[i].state.game.players)assert.equal(p.hand!==null,p.seat===i);
  const own=clients[2].state.game.players[2].hand,session=clients[2].session;
  clients[2].close();clients[2]=await new Client(`ws://127.0.0.1:${port}/mahjong/ws`).open();
  await clients[2].request({type:'resume',code,token:session.token});await clients[2].until(s=>s?.game);assert.deepEqual(clients[2].state.game.players[2].hand,own);
  let steps=0;
  while(clients[0].state.game.phase!=='finished'&&steps++<2500){
   const c=clients.find(c=>c.state.game.options.length);assert(c,'at least one player can act');
   const ack=await c.request({type:'action',decision:c.state.game.decision,...choose(c.state)});
   for(const p of clients)await p.until(s=>s.revision>=ack.revision);
   const views=clients.map(c=>c.state.game);
   assert(views.every(v=>v.decision===views[0].decision));
   for(const v of views){
    if(['settlement','finished'].includes(v.phase)){assert.equal(typeof v.advice.title,'string');assert.equal(typeof v.advice.text,'string');}
    else assert.equal(v.advice,undefined);
   }
   for(let i=0;i<4;i++)for(const p of views[i].players)if(i!==p.seat&&!p.revealed)assert.equal(p.hand,null);
  }
  assert.equal(clients[0].state.game.phase,'finished'); console.log(mode,'finished in',steps,'actions');
  assert.deepEqual(clients[0].state.game.players.map(p=>p.score),clients[3].state.game.players.map(p=>p.score));
 }finally{for(const c of clients)c.close();await app.close();rmSync(dir,{recursive:true,force:true});}
});

for(const mode of ['riichi','sichuan','mcr'])test(`${mode}: one WebSocket player and three server bots complete a match`,{timeout:45000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'nai-solo-')),app=createMahjongServer({dataDir:dir,maxMessages:100000,botThinkMs:0,tickMs:1});let client;
 try{
  app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
  client=await new Client(`ws://127.0.0.1:${app.server.address().port}/ws`).open();
  await client.request({type:'create',nickname:'单人验收',mode,settings:{length:'east',rounds:4}});
  await client.request({type:'ready',ready:true});await client.request({type:'start'});
  await client.until(s=>s?.game);assert.equal(client.state.players.filter(p=>p.bot).length,3);
  let steps=0;
  while(client.state.game.phase!=='finished'&&steps++<1500){
   await client.until(s=>s.game.options.length||s.game.phase==='finished');
   if(client.state.game.phase==='finished')break;
   const g=client.state.game;
   for(const p of g.players)if(p.seat!==client.state.you&&!p.revealed)assert.equal(p.hand,null);
   const ack=await client.request({type:'action',...chooseBotAction(g,client.state.you)});
   await client.until(s=>s.revision>=ack.revision);
  }
  assert.equal(client.state.game.phase,'finished');
  assert.equal(client.state.game.players.reduce((n,p)=>n+p.score,0),mode==='riichi'?100000:0);
  const code=client.state.code;await client.request({type:'leave'});assert(!app.store.rooms.has(code));
  console.log(mode,'solo completed with',steps,'human actions');
 }finally{client?.close();await app.close();rmSync(dir,{recursive:true,force:true});}
});
