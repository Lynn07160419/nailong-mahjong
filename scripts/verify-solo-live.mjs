import WebSocket from 'ws';
import {once,EventEmitter} from 'node:events';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {chooseBotAction} from '../server/bots.mjs';
const base=new URL(process.argv[2]||'http://127.0.0.1:4173/');
const recovery=process.argv.includes('--resume')?JSON.parse(readFileSync(0,'utf8')):null;
class Client extends EventEmitter{
 constructor(){super();const url=new URL('ws',base);url.protocol=base.protocol==='https:'?'wss:':'ws:';this.ws=new WebSocket(url,{origin:base.origin});this.pending=new Map();this.seq=0;this.state=null;this.ws.on('error',()=>{});
 this.ws.on('message',raw=>{const m=JSON.parse(raw);if(m.type==='state'){this.state=m.room;this.emit('state');}if(m.type==='session')this.session=m;if(m.type==='ack'||m.type==='error'){const p=this.pending.get(m.requestId);if(p){this.pending.delete(m.requestId);m.type==='ack'?p.resolve(m):p.reject(new Error(m.message));}}});}
 async open(){await once(this.ws,'open');return this;}
 send(body){const requestId=++this.seq;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Request timeout: '+body.type)),10000);this.pending.set(requestId,{resolve:m=>{clearTimeout(timer);resolve(m);},reject:e=>{clearTimeout(timer);reject(e);}});this.ws.send(JSON.stringify({...body,requestId}));});}
 async until(check){if(check(this.state))return;await new Promise((resolve,reject)=>{let timer;const idle=()=>{clearTimeout(timer);timer=setTimeout(()=>{this.off('state',done);reject(new Error('No state progress for 20 seconds'));},20000);};const done=()=>{if(check(this.state)){clearTimeout(timer);this.off('state',done);resolve();}else idle();};idle();this.on('state',done);});}
 close(){this.ws.close();}
}
const health=await (await fetch(new URL('api/health',base))).json();assert.equal(health.version,JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).version);
assert.equal((await fetch(new URL('game/learn.js',base))).status,200);
const reports=[];
const onlyMode=process.argv.find(arg=>arg.startsWith('--mode='))?.slice(7);
if(onlyMode)assert(['sichuan','riichi','mcr'].includes(onlyMode));
for(const mode of (onlyMode?[onlyMode]:['sichuan','riichi','mcr'])){
 let c=await new Client().open(),code,finished=false;
 try{
  if(recovery&&mode==='sichuan')await c.send({type:'resume',code:recovery.code,token:recovery.token});
  else{await c.send({type:'create',nickname:'补位验收',mode,settings:{length:'east',rounds:4}});await c.send({type:'ready',ready:true});await c.send({type:'start'});}
  await c.until(s=>s?.game);code=c.state.code;
  assert.equal(c.state.players.filter(p=>p.bot).length,3);
  const saved=c.session;c.close();c=await new Client().open();await c.send({type:'resume',code,token:saved.token});await c.until(s=>s?.game);assert.equal(c.state.you,saved.seat);
  console.log(mode+': one real '+(base.protocol==='https:'?'WSS':'WS')+' client + three server bots; reconnected. Room '+code);
  let steps=0,scoredRounds=recovery&&mode==='sichuan'?recovery.previousScoredRounds:0,lastRound=null;
  while(c.state.game.phase!=='finished'&&steps++<2000){
   await c.until(s=>s.game.options.length||s.game.phase==='finished');
   if(c.state.game.phase==='finished')break;
   const g=c.state.game;
   for(const p of g.players)if(p.seat!==c.state.you&&!p.revealed)assert.equal(p.hand,null);
   if(g.phase==='settlement'&&g.round!==lastRound){
    if(mode==='sichuan'||mode==='mcr'){const sums=[0,0,0,0];for(const p of g.summary.details){sums[p.from]-=p.amount;sums[p.to]+=p.amount;}assert.deepEqual(sums,g.summary.deltas);}
    scoredRounds++;lastRound=g.round;console.log(mode+': '+g.round+' auto-scored; human actions '+steps);
   }
   const ack=await c.send({type:'action',...chooseBotAction(g,c.state.you)});await c.until(s=>s.revision>=ack.revision);
  }
  assert.equal(c.state.game.phase,'finished');const scores=c.state.game.players.map(p=>p.score);assert.equal(scores.reduce((a,b)=>a+b,0),mode==='riichi'?100000:0);
  await c.send({type:'leave'});finished=true;reports.push({mode,code,steps,continuedAfterHarnessTimeout:Boolean(recovery&&mode==='sichuan'),scoredRounds,scores,finished:true,cleaned:true});console.log('PASS: '+mode+' solo match finished and test room removed.');
 }finally{c.close();if(!finished&&code)console.error('Unfinished acceptance room: '+code);}
}
await writeFile(new URL('../deploy/solo-live-verification'+(onlyMode?'-'+onlyMode:'')+'.json',import.meta.url),JSON.stringify({version:health.version,url:base.href,time:new Date().toISOString(),reports},null,2)+'\n');
