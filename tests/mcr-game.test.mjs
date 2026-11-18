import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {McrGame} from '../server/mcr.mjs';
import {RoomStore} from '../server/rooms.mjs';
import {chooseMcrAction} from '../server/mcr-bot.mjs';
import {Practice} from '../game/practice.js';
import {compactCodes} from '../game/tiles.js';
import {meld} from './mcr-fixtures.mjs';
let id=0;
const hand=text=>(Array.isArray(text)?text:compactCodes(text)).map(code=>({code,id:'fixture-'+(++id)}));
const command=(g,seat,choice)=>g.action(seat,{decision:g.decisionKey,choice});
const restore=g=>new McrGame({saved:g.export()});
function fixture(){
 const g=new McrGame();g.tableOrder=[0,1,2,3];g.initialOrder=[0,1,2,3];g.round=1;g.roundWind=0;g.dealer=0;g.turn=0;g.setPhase('playing');g.lastDiscard=null;g.response=null;
 for(const p of g.players)Object.assign(p,{hand:hand('m13579p2468s1357'),river:[],melds:[],flowers:[],drawnId:null,drawSource:null});return g;
}
function setMeld(p,text,concealed=false){const m=meld(text,concealed);m.ids=m.tiles.map(()=>`fixture-${++id}`);p.melds.push(m);}
function assertEntities(g){
 const ids=[...g.wall.map(t=>t.id),...g.players.flatMap(p=>[...p.hand.map(t=>t.id),...p.flowers.map(t=>t.id),...p.river.filter(t=>!t.called).map(t=>t.id),...p.melds.flatMap(m=>m.ids)])];
 assert.equal(ids.length,144);assert.equal(new Set(ids).size,144);
}
test('MCR: automatic and manual flower replacement use the wall tail, and flower draw clears kong status',()=>{
 let g=fixture(),p=g.players[0];p.hand=hand([...compactCodes('m13579p2468s1357'),'f1']);g.autoFlowers[0]=false;
 g.wall=hand(['m2','f2']);p.drawnId=p.hand.at(-1).id;p.drawSource='kong';
 command(g,0,'flower:'+p.hand.at(-1).id);assert.equal(p.hand.at(-1).code,'f2');assert.equal(p.drawSource,'flower');assert.equal(p.flowers.length,1);
 g=restore(g);p=g.players[0];command(g,0,'flower:'+p.hand.at(-1).id);assert.equal(p.hand.at(-1).code,'m2');assert.equal(g.wall.length,0);assert.equal(p.flowers.length,2);
 assert.equal(g.phase,'playing');command(g,0,'discard:'+p.hand.at(-1).id);if(g.phase==='reaction')g.timeout();assert.equal(g.phase,'settlement');
 g=fixture();g.autoFlowers[0]=true;g.players[0].hand=hand('m13579p2468s1357');g.wall=hand(['f3','m2','f4']);g.draw(0,'normal');
 assert.deepEqual(g.players[0].flowers.map(t=>t.code),['f3','f4']);assert.equal(g.players[0].hand.at(-1).code,'m2');assert.equal(g.players[0].drawSource,'flower');
 g=fixture();g.autoFlowers[0]=false;g.players[0].hand=hand(['f5']);g.wall=hand(['m2']);command(g,0,'discard:'+g.players[0].hand[0].id);assert.equal(g.players[0].river[0].code,'f5');assert.equal(g.players[0].flowers.length,0);assert.equal(g.turn,1);
});
test('MCR: initial manual flowers advance dealer-first, persist and can be skipped',()=>{
 let g=fixture();g.autoFlowers=[false,false,false,false];g.initialFlowerOrder=[0,1,2,3];g.initialFlowerIndex=0;
 for(const p of g.players)p.hand=hand(['f'+(p.seat+1)]);g.wall=hand(['m1','p2','s3','z4']);g.processInitialFlowers();
 for(const seat of [0,1,2,3]){assert.equal(g.phase,'buhua');assert.equal(g.turn,seat);g=restore(g);command(g,seat,seat===2?'keepFlowers':g.options(seat).find(o=>o.kind==='flower').id);}
 assert.equal(g.phase,'playing');assert.equal(g.turn,0);assert.equal(g.players[2].hand[0].code,'f3');assert.equal(g.players[1].drawnId,null);
 g=fixture();g.wall=hand(['m2']);g.players[0].hand.push(...hand(['f1']));g.autoFlowers[0]=false;g.setAutoFlowers(0,true);assert(!g.players[0].hand.some(t=>t.code==='f1'));assert.equal(g.players[0].flowers.length,1);
});
test('MCR: one winner by turn order, independent of response arrival, with restore mid-response',()=>{
 let g=fixture();g.players[0].hand=hand('z1');g.players[1].hand=hand('m123456789p234z1');g.players[2].hand=hand('s123456789p678z1');
 command(g,0,'discard:'+g.players[0].hand[0].id);assert(g.options(1).some(o=>o.kind==='win'));assert(g.options(2).some(o=>o.kind==='win'));
 command(g,2,'ron');assert.equal(g.phase,'reaction');g=restore(g);command(g,1,'ron');
 assert.equal(g.phase,'settlement');assert.deepEqual(g.summary.winners,[1]);assert.equal(g.scores.reduce((a,b)=>a+b),0);assert.equal(g.summary.details.length,3);
 const before=[...g.scores];assert.throws(()=>command(g,2,'ron'));assert.deepEqual(g.scores,before);assert.deepEqual(restore(g).view(0),g.view(0));
});
test('MCR: chi is upstream-only and loses to pong; called river is only a display copy',()=>{
 const g=fixture();g.players[0].hand=hand('m5');g.players[1].hand=hand('m34p13579s2468z12');g.players[2].hand=hand('m55p13579s2468z12');g.players[3].hand=hand('m34p13579s2468z12');
 command(g,0,'discard:'+g.players[0].hand[0].id);assert(g.options(1).some(o=>o.kind==='chi'));assert(!g.options(3).some(o=>o.kind==='chi'));
 command(g,1,'chi:3');command(g,2,'pong');assert.equal(g.turn,2);assert.equal(g.phase,'playing');assert.equal(g.players[0].river[0].called,true);assert(g.players[2].melds[0].ids.includes(g.players[0].river[0].id));
 assert.equal(g.players[2].drawnId,null);assert(!g.options(2).some(o=>o.kind==='win'||o.kind==='kong'));
});
test('MCR: added kong is offered before mutation; rob leaves original pong and no kong payment',()=>{
 let g=fixture(),p=g.players[0];setMeld(p,'m555');p.hand=hand('p123s456z1122m5');p.drawnId=p.hand.at(-1).id;p.drawSource='normal';g.players[1].hand=hand('m46p123s456789z11');
 command(g,0,'added:0');assert.equal(g.phase,'reaction');assert.equal(p.melds[0].tiles.length,3);assert.equal(p.hand.length,11);g=restore(g);
 command(g,1,'ron');assert.equal(g.phase,'settlement');assert.equal(g.players[0].melds[0].tiles.length,3);assert.equal(g.players[0].hand.length,10);assert(g.summary.yaku.some(y=>y.name==='抢杠和'));assert.equal(g.summary.details.length,3);
});
test('MCR: hidden kongs stay private until settlement; legal waits distinguish below eight and self-draw only',()=>{
 const g=fixture();setMeld(g.players[0],'m2222',true);g.players[0].hand=hand('p345678s789z11');g.players[0].drawnId=g.players[0].hand.at(-1).id;
 assert.deepEqual(g.view(1).players[0].melds[0].tiles,['_','_','_','_']);assert(!JSON.stringify(g.view(1).players[0]).includes('fixture-')); // Opponent IDs are omitted except public rivers.
 assert.deepEqual(g.view(0).players[0].melds[0].tiles,['m2','m2','m2','m2']);
 const h=fixture();setMeld(h.players[0],'m123');h.players[0].hand=hand('p234678s456z2');const wait=h.waits(0).find(w=>w.code==='z2');assert(wait);assert(!wait.ron&&!wait.selfDraw);assert(h.view(0).waitDetails.some(w=>w.code==='z2'));assert(!h.view(0).waits.includes('z2'));
 const selfOnly=fixture();selfOnly.players[0].hand=hand('m123123p456s678p8');const w=selfOnly.waits(0).find(w=>w.code==='p8');assert(!w.ron&&w.selfDraw);assert.equal(w.ronPoints,6);assert.equal(w.selfPoints,8);
 h.endDraw();assert.deepEqual(g.view(1).players[0].hand,null);g.endDraw();assert(g.view(1).players[0].hand);assert(g.view(1).players[0].melds[0].tiles.every(c=>c==='m2'));
});
test('MCR: complete games conserve 144 unique entities, select only legal bot moves and restore every phase',()=>{
 let g=new McrGame({rounds:4}),steps=0,wins=0;
 while(g.phase!=='finished'&&steps++<2000){assertEntities(g);const actor=[0,1,2,3].find(s=>g.options(s).length);assert.notEqual(actor,undefined);const v=g.view(actor);for(const p of v.players)if(p.seat!==actor&&!p.revealed)assert.equal(p.hand,null);
  const a=chooseMcrAction(v,actor);assert(g.options(actor).some(o=>o.id===a.choice));g.action(actor,a);if(g.phase==='settlement'&&g.summary.winners.length)wins++;
  if(steps%19===0){const saved=g.export();g=restore(g);assert.deepEqual(g.export(),saved);}assert.equal(g.scores.reduce((a,b)=>a+b),0);
 }
 assert.equal(g.phase,'finished');assertEntities(g);
});
test('MCR: sixteen pans rotate four circles without a repeat dealer or dealer multiplier',()=>{
 const g=new McrGame({rounds:16}),initial=[...g.initialOrder],orders=[[0,1,2,3],[1,0,3,2],[2,3,1,0],[3,2,0,1]];
 for(let round=1;round<=16;round++){
  assert.equal(g.round,round);assert.equal(g.roundWind,Math.floor((round-1)/4));assert.deepEqual(g.tableOrder,orders[g.roundWind].map(i=>initial[i]));assert.equal(g.wind(g.dealer),0);
  const dealer=g.dealer;g.endDraw();g.timeout();if(round<16){if(round%4)assert.notEqual(g.dealer,dealer);assertEntities(g);}
 }
 assert.equal(g.phase,'finished');assert.deepEqual(g.scores,[0,0,0,0]);
});
test('MCR: unknown snapshots are quarantined intact, old two modes survive, errors pause without leaking diagnostics',()=>{
 const dir=mkdtempSync(join(tmpdir(),'nai-mcr-'));
 try{
  const s=new RoomStore({dataDir:dir});for(const mode of ['riichi','sichuan','mcr']){const {room}=s.create('恢复验收',mode);s.command(room.code,0,{type:'ready',ready:true});s.command(room.code,0,{type:'start'});}s.save();s.close();
  const path=join(dir,'rooms.json'),json=JSON.parse(readFileSync(path));json.rooms.push({...structuredClone(json.rooms[0]),mode:'future',code:'999999'});writeFileSync(path,JSON.stringify(json));
  const restored=new RoomStore({dataDir:dir});assert.equal(restored.rooms.size,3);assert.equal(restored.quarantined[0].mode,'future');restored.save();assert.equal(JSON.parse(readFileSync(path)).quarantined[0].code,'999999');
  const room=[...restored.rooms.values()].find(r=>r.mode==='mcr');const actor=room.engine.turn;room.engine.players[actor].hand=hand('m11111234567899');room.engine.players[actor].drawnId=room.engine.players[actor].hand.at(-1).id;
  const v=restored.public(room,actor);assert.equal(v.game.phase,'paused');assert(!JSON.stringify(v).includes('stack'));assert(room.engine.fault.stack);assert.equal(room.deadline,null);assert.equal(restore(room.engine).phase,'paused');restored.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('MCR: guided course finishes with a four-action practice round',()=>{
 const p=new Practice('mcr');
 while(p.lesson.id!=='round'){
  const l=p.lesson;
  if(l.kind==='recognize')p.select(l.hand.indexOf(l.target));
  else if(['sequence','triplet','pair'].includes(l.kind)){for(let i=0;i<l.count;i++)p.select(i);p.submit('confirm');}
  else p.submit(l.answer);
  if(p.done)assert(p.next());
 }
 p.submit('draw');assert.equal(p.stage,1);assert(!p.done);p.select(p.lesson.hand.indexOf('p9'));p.submit('confirm');assert.equal(p.stage,2);p.submit('draw');assert.equal(p.stage,3);p.submit('tsumo');assert(p.done);assert.equal(p.completed.size,p.lessons.length);
});
