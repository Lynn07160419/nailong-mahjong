import WebSocket from 'ws';
import {chooseBotAction} from '../server/bots.mjs';
import {once,EventEmitter} from 'node:events';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const base=new URL(process.argv[2]||'http://127.0.0.1:4173/');
const socketProtocol=base.protocol==='https:'?'WSS':'WS';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
class Client extends EventEmitter {
 constructor(){super();const url=new URL('ws',base);url.protocol=base.protocol==='https:'?'wss:':'ws:';this.ws=new WebSocket(url,{origin:base.origin});this.seq=0;this.pending=new Map();this.times=[];this.state=null;
 this.ws.on('message',raw=>{const m=JSON.parse(raw);if(m.type==='state'){this.state=m.room;this.emit('state');}if(m.type==='session')this.session=m;if(m.type==='left'){this.state=null;this.session=null;this.emit('state');}if(m.type==='ack'||m.type==='error'){const p=this.pending.get(m.requestId);if(p){this.pending.delete(m.requestId);m.type==='error'?p.reject(new Error(m.message)):p.resolve(m);}}});this.ws.on('error',()=>{});
 }
 async open(){await once(this.ws,'open');return this;}
 async send(message){this.times=this.times.filter(t=>Date.now()-t<10100);if(this.times.length>=40)await delay(10200-(Date.now()-this.times[0]));this.times.push(Date.now());const requestId=++this.seq;
 return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Live request timeout: '+message.type)),12000);this.pending.set(requestId,{resolve:m=>{clearTimeout(timer);resolve(m);},reject:e=>{clearTimeout(timer);reject(e);}});this.ws.send(JSON.stringify({...message,requestId}));});}
 async until(predicate){if(predicate(this.state))return;await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.off('state',listener);reject(new Error('Live state timeout'));},15000);const listener=()=>{if(predicate(this.state)){clearTimeout(timer);this.off('state',listener);resolve();}};this.on('state',listener);});}
 close(){this.ws.close();}
}
const reports=[];
for(const path of ['','game/app.js','game/ui.css','game/learn.css','game/audio.js','game/fx.js','game/rules.js','manifest.webmanifest','assets/ui/icon-192.png','assets/tiles/dots-1.webp','game/fonts.css','game/labels.js','game/modes.js','game/mcr-guide.js','game/mcr-patterns.js','game/practice.js','game/viewport.js','game/learn.js','game/tiles.js','styles.css','assets/fonts/noto-sans-sc-ui-v1.woff2','assets/fonts/noto-sans-sc-extra-v1.woff2','catalog.html','assets/ui/naiwa.webp','assets/ui/naigou.webp','assets/ui/naiji.webp','assets/ui/naidan.webp','assets/tiles/manifest.json','api/health'])assert.equal((await fetch(new URL(path,base))).status,200,path);
for(const path of ['.data/rooms.json','server/index.mjs'])assert.equal((await fetch(new URL(path,base))).status,404,path);
const expectedVersion=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8')).version;
assert.deepEqual(await (await fetch(new URL('api/health',base))).json(),{ok:true,version:expectedVersion});
for(const path of ['index.html','game/app.js','game/ui.css','game/learn.css','game/audio.js','game/fx.js','game/rules.js','manifest.webmanifest','assets/ui/icon-192.png','assets/tiles/dots-1.webp','game/fonts.css','game/labels.js','game/modes.js','game/mcr-guide.js','game/mcr-patterns.js','game/practice.js','game/viewport.js','game/learn.js','game/tiles.js','styles.css','assets/fonts/noto-sans-sc-ui-v1.woff2','assets/fonts/noto-sans-sc-extra-v1.woff2','assets/ui/naiwa.webp','assets/ui/naigou.webp','assets/ui/naiji.webp','assets/ui/naidan.webp','assets/tiles/honor-red.png']){
 const online=Buffer.from(await (await fetch(new URL(path,base))).arrayBuffer());
 const local=await readFile(new URL('../'+path,import.meta.url));
 assert.equal(createHash('sha256').update(online).digest('hex'),createHash('sha256').update(local).digest('hex'),path);
}
console.log('PASS: '+base.protocol+' resources at '+base.pathname+', private-file denial, version and UI asset checksums.');
for(const mode of ['riichi','sichuan','mcr']){
 const clients=[];let code,finished=false;
 try{
  for(let i=0;i<4;i++)clients.push(await new Client().open());
  await clients[0].send({type:'create',nickname:'验收·甲',mode,settings:{length:'east',rounds:4}});await clients[0].until(s=>s?.code);code=clients[0].state.code;
  await clients[0].send({type:'seat',seat:2});await clients[0].until(s=>s.you===2&&s.host===2);
  await clients[0].send({type:'ready',ready:true});
  await clients[0].send({type:'seat',seat:0});await clients[0].until(s=>s.you===0&&s.host===0&&!s.players[0].ready);
  for(let i=1;i<4;i++)await clients[i].send({type:'join',nickname:`验收·${i}`,code});
  for(const c of clients)await c.send({type:'ready',ready:true});
  const started=await clients[0].send({type:'start'});for(const c of clients)await c.until(s=>s?.revision>=started.revision&&s.game);
  const old=clients[2],saved=old.session,hand=old.state.game.players[2].hand;old.close();clients[2]=await new Client().open();
  const rejoined=await clients[2].send({type:'resume',code,token:saved.token});for(const c of clients)await c.until(s=>s?.revision>=rejoined.revision);
  assert.deepEqual(clients[2].state.game.players[2].hand,hand);console.log(mode+': '+socketProtocol+' four seats ready; reconnect retained hand. Room '+code);
  let steps=0;
  while(clients[0].state.game.phase!=='finished'&&steps++<2500){
   const c=clients.find(c=>c.state.game.options.length);assert(c,'waiting for a legal actor');
   const g=c.state.game,p=g.players[c.state.you],options=g.options;
   const action=chooseBotAction(g,c.state.you);
   const ack=await c.send({type:'action',decision:g.decision,...action});for(const client of clients)await client.until(s=>s.revision>=ack.revision);
   for(const client of clients)for(const player of client.state.game.players)if(player.seat!==client.state.you&&!player.revealed)assert.equal(player.hand,null);
   assert(clients.every(client=>client.state.game.decision===clients[0].state.game.decision));
   if(steps%100===0)console.log(mode+': '+steps+' actions synchronized; '+clients[0].state.game.round);
  }
  assert.equal(clients[0].state.game.phase,'finished');finished=true;
  const scores=clients[0].state.game.players.map(p=>p.score);assert.equal(scores.reduce((a,b)=>a+b,0),mode==='riichi'?100000:0);
  for(const c of clients)assert.deepEqual(c.state.game.players.map(p=>p.score),scores);
  for(const c of clients){await c.send({type:'leave'});await c.until(s=>s===null);}
  reports.push({mode,code,steps,scores,finished:true,cleaned:true});console.log('PASS: '+mode+' complete public match, '+steps+' actions; all four players left and test room removed.');
 }finally{for(const c of clients)c.close();if(code&&!finished)console.error('Unfinished test room retained for recovery: '+code);}
}
const exitReports=[];
for(const mode of ['riichi','sichuan','mcr']){
 const clients=[];let code;
 try{
  for(let i=0;i<2;i++)clients.push(await new Client().open());
  await clients[0].send({type:'create',nickname:'接管验收·甲',mode});await clients[0].until(s=>s?.code);code=clients[0].state.code;
  const token=clients[0].session.token;
  await clients[1].send({type:'join',nickname:'接管验收·乙',code});
  for(const c of clients)await c.send({type:'ready',ready:true});await clients[0].send({type:'start'});
  await assert.rejects(clients[0].send({type:'leave'}),/再次确认/);
  await clients[0].send({type:'leave',confirmed:true});await clients[1].until(s=>s?.players[0]?.bot);
  assert.equal(clients[1].state.host,1);assert.match(clients[1].state.players[0].name,/托管/);
  await assert.rejects(clients[0].send({type:'resume',code,token}),/失效/);
  for(const p of clients[1].state.game.players)if(p.seat!==1&&!p.revealed)assert.equal(p.hand,null);
  await clients[1].send({type:'leave'});await clients[1].until(s=>s===null);
  exitReports.push({mode,code,confirmationRequired:true,takeover:true,oldTokenRevoked:true,lastHumanExit:true,cleaned:true});
  console.log('PASS: '+mode+' confirmed exit, bot takeover, old token rejected, final human left directly. Room '+code);
 }finally{
  for(const c of clients){if(c.session?.code===code)await c.send({type:'leave',confirmed:true}).catch(e=>console.error('Test cleanup:',code,e.message));c.close();}
 }
}
const result={version:expectedVersion,url:base.href,time:new Date().toISOString(),checks:'public '+base.protocol.slice(0,-1).toUpperCase()+'/'+socketProtocol+', seat changes, ready reset, four clients, full matches, reconnect, privacy, scores, confirmed exit, bot takeover, solo exit, cleanup',reports,exitReports};
await writeFile(new URL('../deploy/live-verification.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
