import WebSocket from 'ws';
import {EventEmitter,once} from 'node:events';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {chooseBotAction} from '../server/bots.mjs';
import {replayStateAt,applyReplayChanges} from '../game/replay.js';

const base=new URL(process.argv[2]||'http://127.0.0.1:4173/');
const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url))).version;
const files=['index.html','game/app.js','game/rules.js','game/replay.js','game/replay-view.js','game/replay.css'];
for(const file of files){
  const response=await fetch(new URL(file,base));assert.equal(response.status,200,file);
  const remote=Buffer.from(await response.arrayBuffer()),local=await readFile(new URL('../'+file,import.meta.url));
  const hash=b=>createHash('sha256').update(b).digest('hex');assert.equal(hash(remote),hash(local),file);
}
assert.deepEqual(await (await fetch(new URL('api/health',base))).json(),{ok:true,version});
for(const file of ['.data/rooms.json','server/replay.mjs','tests/replay-preview-server.mjs'])assert.equal((await fetch(new URL(file,base))).status,404);
console.log('PASS: version, public asset hashes, private-file denial');

class Client extends EventEmitter{
  constructor(){
    super();this.sequence=0;this.pending=new Map();this.lastSent=0;this.received=[];
    const url=new URL('ws',base);url.protocol=base.protocol==='https:'?'wss:':'ws:';
    this.ws=new WebSocket(url,{origin:base.origin});this.ws.on('error',()=>{});
    this.ws.on('message',raw=>{
      const m=JSON.parse(raw);this.received.push(m);if(this.received.length>20)this.received.shift();
      if(m.type==='state'){this.state=m.room;this.emit('state');}
      if(m.type==='session')this.session=m;
      if(m.type==='left'){this.state=null;this.session=null;this.emit('state');}
      if(['ack','error'].includes(m.type)){
        const job=this.pending.get(m.requestId);if(!job)return;
        this.pending.delete(m.requestId);clearTimeout(job.timer);
        m.type==='ack'?job.resolve(m):job.reject(new Error(m.message));
      }
    });
  }
  async open(){await once(this.ws,'open');return this;}
  async send(body){
    await delay(Math.max(0,this.lastSent+200-Date.now()));this.lastSent=Date.now();
    const requestId=++this.sequence;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.pending.delete(requestId);reject(new Error('Request timeout: '+body.type));},15000);
      this.pending.set(requestId,{resolve,reject,timer});this.ws.send(JSON.stringify({...body,requestId}));
    });
  }
  async until(predicate){
    if(predicate(this.state))return;
    await new Promise((resolve,reject)=>{
      const done=()=>{if(predicate(this.state)){clearTimeout(timer);this.off('state',done);resolve();}};
      const timer=setTimeout(()=>{this.off('state',done);reject(new Error('State timeout'));},20000);this.on('state',done);
    });
  }
  close(){this.ws.close();}
}
const reports=[];
for(const mode of ['sichuan','riichi','mcr']){
  const clients=[];
  try{
    for(let i=0;i<4;i++)clients.push(await new Client().open());
    await clients[0].send({type:'create',nickname:'复盘验收甲',mode,settings:{botLevel:'low',rounds:4,length:'east'}});
    await clients[0].until(s=>s?.code);const code=clients[0].state.code;
    await assert.rejects(clients[1].send({type:'replay',id:'sc:1'}),/加入房间/);
    for(let i=1;i<4;i++){
      await clients[i].send({type:'join',code,nickname:'复盘验收'+['甲','乙','丙','丁'][i]});
      await clients[i].send({type:'ready',ready:true});
    }
    const start=await clients[0].send({type:'start'});
    await Promise.all(clients.map(c=>c.until(s=>s?.revision>=start.revision)));
    const firstID={sichuan:'sc:1',riichi:'jp:1',mcr:'mcr:1'}[mode];
    await assert.rejects(clients[0].send({type:'replay',id:firstID}),/还没打完/);
    let actions=0;
    while(actions++<650){
      const state=clients[0].state;
      if(state.game.phase==='settlement'&&state.game.replay?.current)break;
      if(state.game.phase!=='settlement'){
        assert.equal(state.game.replay,null);
        for(const c of clients)for(const p of c.state.game.players)if(p.seat!==c.state.you)assert.equal(p.hand,null);
      }
      const actor=clients.find(c=>c.state.game.options.length);assert(actor);
      const ack=await actor.send({type:'action',...chooseBotAction(actor.state.game,actor.state.you,'low')});
      await Promise.all(clients.map(c=>c.until(s=>s?.revision>=ack.revision)));
    }
    const game=clients[0].state.game;assert.equal(game.phase,'settlement');assert(game.replay.current);
    const {replay}=await clients[0].send({type:'replay',id:game.replay.id});
    await Promise.all(clients.map(c=>c.until(s=>s?.players[0].reviewing)));
    assert.equal(clients[0].state.deadline,null);
    for(const c of clients.slice(1))assert(c.received.every(m=>!JSON.stringify(m).includes('"initial"')&&!JSON.stringify(m).includes('"changes"')));
    assert(replay.complete);assert.equal(replay.wall,undefined);assert.equal(replay.lastState,undefined);
    const final=replayStateAt(replay,replay.steps.length);
    for(const p of game.players){
      assert.deepEqual(final.players[p.seat].hand.toSorted(),p.hand.map(t=>t.code).toSorted());
      assert.equal(final.players[p.seat].score,p.score);
      assert.deepEqual(final.players[p.seat].river.map(t=>t.code),p.river.map(t=>t.code));
    }
    let state=structuredClone(replay.initial),draws=0;
    for(const step of replay.steps){
      const before=structuredClone(state);applyReplayChanges(state,step.changes);
      if(step.type==='draw'){draws++;assert.deepEqual(state.players[step.seat].hand.toSorted(),[...before.players[step.seat].hand,step.tile].toSorted());}
    }
    assert(draws>0);assert(replay.steps.some(s=>s.type==='discard'));
    await clients[0].send({type:'replay-close'});await clients[0].until(s=>!s.players[0].reviewing);assert(clients[0].state.deadline);
    for(const c of clients){
      const ack=await c.send({type:'action',decision:c.state.game.decision,choice:'continue'});
      await Promise.all(clients.map(peer=>peer.until(s=>s?.revision>=ack.revision)));
    }
    assert(!clients[0].state.game.replay.current);
    const previous=await clients[0].send({type:'replay',id:replay.id});assert.deepEqual(previous.replay,replay);
    const nextID=firstID.replace(':1',':2');await assert.rejects(clients[0].send({type:'replay',id:nextID}),/还没打完/);
    for(const c of clients)for(const p of c.state.game.players)if(p.seat!==c.state.you)assert.equal(p.hand,null);
    reports.push({mode,actions,steps:replay.steps.length,draws,bytes:Buffer.byteLength(JSON.stringify(replay)),privateUntilEnd:true,onlyRequesterReceived:true,finalHandsAndScoresMatch:true,previousRoundAvailable:true});
    console.log(`PASS: ${mode}, ${replay.steps.length} steps, ${draws} draws, four-seat replay and next-round privacy`);
  }finally{
    for(const c of clients){if(c.session&&c.ws.readyState===WebSocket.OPEN)await c.send({type:'leave',confirmed:true}).catch(()=>{});c.close();}
  }
}
await writeFile(new URL('../deploy/verification-v3.5.0.json',import.meta.url),JSON.stringify({version,url:base.href,time:new Date().toISOString(),files,reports},null,2)+'\n');
