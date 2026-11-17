import test from 'node:test';
import assert from 'node:assert/strict';
import {McrGame} from '../server/mcr.mjs';
import {RoomStore} from '../server/rooms.mjs';
import {BotWorkerPool} from '../server/bot-worker-pool.mjs';
import {chooseMcrAction} from '../server/mcr-bot.mjs';
import {compactCodes} from '../game/tiles.js';
test('MCR bot declines a pong that destroys the seven-pairs route without reaching eight points',()=>{
 const g=new McrGame();g.tableOrder=[0,1,2,3];g.turn=0;g.players[1].hand=compactCodes('m1122334455p26s8').map((code,i)=>({code,id:'bot-'+i}));g.players[1].melds=[];g.setPhase('playing');g.offerResponses('discard',{id:'offer',code:'m5'});
 const v=g.view(1);assert(v.options.some(o=>o.kind==='pong'));const before=JSON.stringify(v);assert.equal(chooseMcrAction(v,1).choice,'pass');assert.equal(JSON.stringify(v),before);
});
test('MCR worker returns a legal move while the event loop stays responsive; closed workers reject new jobs',async()=>{
 const pool=new BotWorkerPool(),g=new McrGame(),seat=g.turn,v=g.view(seat);let ticks=0;const heartbeat=setInterval(()=>ticks++,1);
 try{const a=await pool.request(v,seat);assert(v.options.some(o=>o.id===a.choice));assert(ticks>0);for(const p of v.players)if(p.seat!==seat)assert.equal(p.hand,null);}
 finally{clearInterval(heartbeat);pool.close();}
 await assert.rejects(pool.request(v,seat),/关闭/);
});
test('MCR stale worker results never mutate the new decision; disabling new rooms keeps active games playable',()=>{
 const s=new RoomStore({botThinkMs:0});
 try{const {room}=s.create('机器人验收','mcr');s.command(room.code,0,{type:'ready',ready:true});s.command(room.code,0,{type:'start'});const old=room.engine.decisionKey;room.engine.setPhase('playing');const before=room.engine.export();
  room.botDeadline=null;room.deadline=null;s.botResults.push({code:room.code,seat:1,decision:old,action:{decision:old,choice:'bad'}});s.tick();assert.deepEqual(room.engine.export(),before);
  process.env.MCR_CREATE_ENABLED='false';assert.throws(()=>s.create('暂停开房','mcr'),/暂不接受/);assert.equal(s.public(room,0).mode,'mcr');const actor=room.engine.turn,opts=room.engine.options(actor);assert(opts.length);room.engine.action(actor,{decision:room.engine.decisionKey,choice:opts.find(o=>o.kind==='win')?.id||opts.find(o=>o.kind==='discard').id});
 }finally{delete process.env.MCR_CREATE_ENABLED;s.close();}
});
