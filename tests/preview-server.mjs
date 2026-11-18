// Local-only reproducible UI scenarios. Never imported by the production server.
import Majiang from '@kobalab/majiang-core';
import {compactCodes} from '../game/tiles.js';
import {createMahjongServer} from '../server/index.mjs';
const app=createMahjongServer({dataDir:null,turnMs:3600000,responseMs:3600000,botThinkMs:3600000});
const privateView=app.store.public.bind(app.store);
app.store.public=(room,seat)=>{
  const view=privateView(room,seat);
  if(view.game&&room.players[seat].name.includes('布局')){
    // Deliberately dense, synthetic rivers are for browser layout checks only.
    view.deadline=Date.now()+55000;
    for(const p of view.game.players)p.river=Array.from({length:27},(_,i)=>({code:['m','p','s'][(i+p.seat)%3]+(i%9+1),called:i===4,riichi:view.mode==='riichi'&&i===16,last:p.seat===seat&&i===26}));
    const other=view.game.players[(seat+1)%4];other.melds=[{tiles:['m1','m1','m1']},{tiles:['p5','p5','p5']},{tiles:['s9','s9','s9']}];other.handCount=4;
    if(view.mode==='riichi')view.game.dora=['p9','z4','z7','s3','m5'];
    if(view.mode==='mcr')view.game.players[seat].flowers=Array.from({length:8},(_,i)=>'f'+(i+1));
  }
  return view;
};
const command=app.store.command.bind(app.store);
app.store.command=(code,seat,message)=>{
  const room=command(code,seat,message);
  if(message.type==='start'&&room.mode==='sichuan'&&/川麻隐私|响应隐私/.test(room.players[seat].name)){
    const g=room.engine,react=room.players[seat].name.includes('响应隐私');let id=0;
    const hand=s=>compactCodes(s).map(code=>({code,id:`preview-private-${id++}`}));
    g.players.forEach(p=>{p.hand=hand('m124789p124789s1');p.missing='s';p.melds=[];p.drawnId=null;p.kongChain=[];});
    g.turn=0;g.players[0].hand=hand('m114478p22356899');
    g.players[2].hand=hand(react?'m124789p1255789':'m123456789p1235');
    if(react)g.players[1].hand=hand('m124789p1255789');
    else g.players[3].hand=hand('m123456789p1239');
    g.wall=hand('m678p9');g.setPhase('playing');
    g.action(0,{decision:g.decisionKey,choice:`discard:${g.players[0].hand.find(t=>t.code==='p5').id}`});
    if(!react){g.action(2,{decision:g.decisionKey,choice:'ron'});g.action(3,{decision:g.decisionKey,choice:'tsumo'});g.wall=[];}
    app.store.mark(room);
  }
  if(message.type==='start'&&room.mode==='sichuan'&&room.players[seat].name.includes('复盘')){
    const g=room.engine;g.players.forEach(p=>p.missing='s');
    const defense=room.players[seat].name.includes('防守');
    g.players[seat].hand=compactCodes(defense?'m124578p12457899':'m124578p11223349').map((code,i)=>({code,id:'preview-coach-'+i}));
    if(defense){const p=g.players[(seat+1)%4];p.missing='p';p.melds=['m333','m666','m999'].map(c=>({tiles:compactCodes(c)}));p.hand=compactCodes('m22p12').map((code,i)=>({code,id:'preview-other-'+i}));}
    g.turn=seat;g.setPhase('playing');app.store.mark(room);
  }
  if(message.type==='action'&&room.mode==='sichuan'&&room.players[seat].name.includes('复盘')&&message.choice.startsWith('discard:')){
    room.engine.endRound('本局结束',false);app.store.mark(room);
  }
  if(message.type==='start'&&room.mode==='riichi'){
    const g=room.engine.game,m=g._model;m.player_id=[seat,(seat+1)%4,(seat+2)%4,(seat+3)%4];m.lunban=0;
    m.shoupai[m.lunban]=Majiang.Shoupai.fromString(room.players[seat].name.includes('胡牌')?'m123p456s234678z11':'m123p456s234678z12');
    for(let i=0;i<4;i++)if(i!==m.lunban)m.shoupai[i]=Majiang.Shoupai.fromString('m258p258s258z1123');
    g._status='zimo';g._reply=[];room.engine.pump();app.store.mark(room);
  }
  if(message.type==='start'&&room.mode==='mcr'&&room.players[seat].name.includes('胡牌')){
    const g=room.engine,p=g.players[seat];p.hand=compactCodes('m123456789p234z11').map((code,i)=>({code,id:'preview-mcr-'+i}));p.drawnId=p.hand.at(-1).id;p.drawSource='normal';p.melds=[];p.flowers=[];g.turn=seat;g.setPhase('playing');app.store.mark(room);
  }
  if(message.type==='action'&&room.mode==='riichi'&&room.engine.phase==='reaction'){
    const decision=room.engine.decisionKey;let called=false;
    for(let i=0;i<4;i++){
      if(i===seat||room.engine.decisionKey!==decision)continue;
      const opts=room.engine.options(i),choice=(!called&&opts.find(o=>o.kind==='pong'))||opts.find(o=>o.kind==='pass');
      if(choice){called ||= choice.kind==='pong';room.engine.action(i,{decision,choice:choice.id});}
    }
    app.store.mark(room);
  }
  return room;
};
app.server.listen(4174,'127.0.0.1',()=>console.log('UI fixtures: http://127.0.0.1:4174/'));
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>app.close().then(()=>process.exit(0)));
