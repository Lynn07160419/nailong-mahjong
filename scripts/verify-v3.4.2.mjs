import WebSocket from 'ws';
import {EventEmitter,once} from 'node:events';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chooseBotAction} from '../server/bots.mjs';

const base=new URL(process.argv[2]||'http://127.0.0.1:4173/');
const version=JSON.parse(await readFile(new URL('../package.json',import.meta.url))).version;
const files=['index.html','catalog.html','RULES.md','game/rules.js','game/app.js','game/learn.js','game/practice.js','game/waiting-lessons.js','game/random-waits.js','game/random-waits-view.js','game/waiting-solver.js','game/waiting-shapes.js','game/bot-levels.js','game/course.css','game/ui.css'];
for(const file of files){
  const response=await fetch(new URL(file,base));assert.equal(response.status,200,file);
  const remote=Buffer.from(await response.arrayBuffer()),local=await readFile(new URL('../'+file,import.meta.url));
  const hash=b=>createHash('sha256').update(b).digest('hex');assert.equal(hash(remote),hash(local),file);
}
assert.deepEqual(await (await fetch(new URL('api/health',base))).json(),{ok:true,version});
for(const file of ['.data/rooms.json','server/coach.mjs'])assert.equal((await fetch(new URL(file,base))).status,404);
console.log('PASS: release version, changed public assets and private-file denial');

class Client extends EventEmitter {
  constructor(){
    super();this.sequence=0;this.pending=new Map();const url=new URL('ws',base);url.protocol=base.protocol==='https:'?'wss:':'ws:';
    this.ws=new WebSocket(url,{origin:base.origin});this.ws.on('error',()=>{});
    this.ws.on('message',raw=>{
      const message=JSON.parse(raw);
      if(message.type==='state'){this.state=message.room;this.emit('state');}
      if(message.type==='session')this.session=message;
      if(message.type==='left'){this.state=null;this.session=null;this.emit('state');}
      if(['ack','error'].includes(message.type)){
        const job=this.pending.get(message.requestId);if(!job)return;
        this.pending.delete(message.requestId);clearTimeout(job.timer);
        message.type==='ack'?job.resolve(message):job.reject(new Error(message.message));
      }
    });
  }
  async open(){await once(this.ws,'open');return this;}
  send(body){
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
for(const [mode,level] of [['sichuan','low'],['riichi','medium'],['mcr','high']]){
  const host=await new Client().open(),guest=await new Client().open();
  try{
    await host.send({type:'create',nickname:'发布验收甲',mode,settings:{botLevel:'low',rounds:4,length:'east'}});
    await host.until(s=>s?.code);const code=host.state.code;
    await guest.send({type:'join',code,nickname:'发布验收乙'});await guest.until(s=>s?.code===code);
    await guest.send({type:'ready',ready:true});await host.send({type:'bot-level',level:'high'});
    await guest.until(s=>s.settings.botLevel==='high'&&!s.players[s.you].ready);
    await assert.rejects(guest.send({type:'bot-level',level:'low'}),/房主/);
    await host.send({type:'bot-level',level});await guest.send({type:'ready',ready:true});await host.send({type:'start'});
    await guest.until(s=>s?.game);await host.until(s=>s?.game);
    assert.equal(guest.state.settings.botLevel,level);assert.equal(guest.state.players.filter(p=>p.bot).length,2);
    const hand=JSON.stringify(guest.state.game.players[guest.state.you].hand),session=guest.session;
    const resumed=await new Client().open();
    try{
      await resumed.send({type:'resume',code,token:session.token});await resumed.until(s=>s?.game);
      assert.equal(JSON.stringify(resumed.state.game.players[resumed.state.you].hand),hand);
      await assert.rejects(host.send({type:'leave'}),/再次确认/);
      await host.send({type:'leave',confirmed:true});await host.until(s=>s===null);
      await resumed.until(s=>s.players.filter(p=>p.bot).length===3);
      assert.equal(resumed.state.settings.botLevel,level);
      const cutoff=Date.now()+90000;let actions=0;
      while(Date.now()<cutoff){
        await resumed.until(s=>s?.game&&(s.game.options.length||s.game.players.reduce((n,p)=>n+p.river.length,0)>=3));
        const g=resumed.state.game;
        for(const p of g.players)if(p.seat!==resumed.state.you&&!p.revealed)assert.equal(p.hand,null);
        assert.equal(g.advice,undefined,'Advice must stay hidden until settlement');
        if(g.players.reduce((n,p)=>n+p.river.length,0)>=3)break;
        const choice=chooseBotAction(g,resumed.state.you,level);assert(choice);
        const ack=await resumed.send({type:'action',...choice});actions++;
        await resumed.until(s=>s.revision>=ack.revision);
      }
      assert(resumed.state.game.players.some(p=>p.seat!==resumed.state.you&&p.river.length>0));
      await resumed.send({type:'leave'});await resumed.until(s=>s===null);
      reports.push({mode,level,readyReset:true,reconnected:true,exitConfirmed:true,botTakeover:true,botDiscarded:true,privateAdvice:true,actions,cleaned:true});
      console.log('PASS: '+mode+' '+level+' room, ready reset, reconnect, bot play, confirmed exit and cleanup');
    }finally{
      if(resumed.session)await resumed.send({type:'leave',confirmed:true}).catch(()=>{});
      resumed.close();
    }
  }finally{
    for(const client of [host,guest]){
      if(client.session&&client.ws.readyState===WebSocket.OPEN)await client.send({type:'leave',confirmed:true}).catch(()=>{});
      client.close();
    }
  }
}
const settlements=[];
for(const mode of ['sichuan','riichi','mcr']){
  const clients=[];
  try{
    for(let i=0;i<4;i++)clients.push(await new Client().open());
    await clients[0].send({type:'create',nickname:'结算验收甲',mode,settings:{botLevel:'low',rounds:4,length:'east'}});
    await clients[0].until(s=>s?.code);
    const code=clients[0].state.code;
    for(let i=1;i<4;i++){
      await clients[i].send({type:'join',code,nickname:'结算验收'+['甲','乙','丙','丁'][i]});
      await clients[i].send({type:'ready',ready:true});
    }
    const start=await clients[0].send({type:'start'});
    await Promise.all(clients.map(c=>c.until(s=>s?.revision>=start.revision)));
    let actions=0,privateResponseChecks=0,concealedWinChecks=0;const turnChecks=[];
    while(clients[0].state.game.phase!=='settlement'&&actions<600){
      for(const client of clients)for(const p of client.state.game.players){
        const v=client.state.game;
        if(p.seat!==client.state.you&&!p.revealed)assert.equal(p.hand,null);
        if(v.phase==='waiting'){assert.equal(client.state.deadline,null);assert.equal(v.turn,null);assert.deepEqual(v.options,[]);privateResponseChecks++;}
        if(mode==='sichuan'&&p.seat!==client.state.you){assert.equal(p.revealed,false);assert.equal(p.hand,null);assert.deepEqual(p.winYaku,[]);if(p.won)concealedWinChecks++;}
        if(mode==='sichuan'){const score=v.payments.reduce((n,t)=>n+(t.to===p.seat?t.amount:0)-(t.from===p.seat?t.amount:0),0);assert.equal(p.score,score);assert(v.payments.every(t=>t.kind!=='win'));}
      }
      const before=clients[0].state.game;
      const actor=clients.find(c=>c.state.game.options.length);assert(actor);const actingBefore=actor.state.game;
      const ack=await actor.send({type:'action',...chooseBotAction(actor.state.game,actor.state.you,'low')});actions++;
      await Promise.all(clients.map(c=>c.until(s=>s?.revision>=ack.revision)));
      if(mode==='sichuan'){
        const after=clients[0].state.game,newWins=after.players.filter(p=>p.won&&!before.players[p.seat].won).map(p=>p.seat);
        if(newWins.length&&after.phase==='playing'){
          const ordered=newWins.toSorted((a,b)=>(a-actingBefore.turn+4)%4-(b-actingBefore.turn+4)%4);
          let next=(ordered.at(-1)+1)%4;while(after.players[next].won)next=(next+1)%4;
          for(const c of clients)assert.equal(c.state.game.turn,next);
          const nextView=clients.find(c=>c.state.you===next).state.game;
          assert(nextView.players[next].hand.some(t=>t.drawn));
          turnChecks.push({from:actingBefore.turn,winners:ordered,next,selfDraw:actingBefore.phase==='playing'});
        }
      }
    }
    assert.equal(clients[0].state.game.phase,'settlement');
    const hands=clients[0].state.game.players.map(p=>p.hand.map(t=>t.code));
    for(const c of clients){
      assert(c.state.game.players.every(p=>p.revealed&&Array.isArray(p.hand)));
      assert.deepEqual(c.state.game.players.map(p=>p.hand.map(t=>t.code)),hands);
    }
    const winnerCount=clients[0].state.game.players.filter(p=>p.won).length;
    for(let resolution=0;resolution<4&&clients[0].state.game.phase==='settlement';resolution++){
      for(const c of clients){
        const ack=await c.send({type:'action',decision:c.state.game.decision,choice:'continue'});
        await Promise.all(clients.map(peer=>peer.until(s=>s?.revision>=ack.revision)));
      }
    }
    assert(!['settlement','finished'].includes(clients[0].state.game.phase));
    for(const c of clients)for(const p of c.state.game.players)if(p.seat!==c.state.you)assert.equal(p.hand,null);
    settlements.push({mode,actions,winnerCount,allFourHands:true,handCounts:hands.map(h=>h.length),hiddenNextRound:true,turnChecks,privateResponseChecks,concealedWinChecks});
    console.log('PASS: '+mode+' complete round, four-seat reveal and next-round privacy ('+actions+' actions)');
  }finally{
    for(const c of clients){
      if(c.session)await c.send({type:'leave',confirmed:true}).catch(()=>{});
      c.close();
    }
  }
}
await writeFile(new URL('../deploy/verification-v3.4.2.json',import.meta.url),JSON.stringify({version,url:base.href,time:new Date().toISOString(),files,reports,settlements},null,2)+'\n');
