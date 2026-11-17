// Local-only reproducible UI scenarios. Never imported by the production server.
import Majiang from '@kobalab/majiang-core';
import {createMahjongServer} from '../server/index.mjs';
const app=createMahjongServer({dataDir:null,turnMs:3600000,responseMs:3600000,botThinkMs:3600000});
const command=app.store.command.bind(app.store);
app.store.command=(code,seat,message)=>{
  const room=command(code,seat,message);
  if(message.type==='start'&&room.mode==='riichi'){
    const g=room.engine.game,m=g._model;m.player_id=[seat,(seat+1)%4,(seat+2)%4,(seat+3)%4];m.lunban=0;
    m.shoupai[m.lunban]=Majiang.Shoupai.fromString(room.players[seat].name.includes('胡牌')?'m123p456s234678z11':'m123p456s234678z12');
    for(let i=0;i<4;i++)if(i!==m.lunban)m.shoupai[i]=Majiang.Shoupai.fromString('m258p258s258z1123');
    g._status='zimo';g._reply=[];room.engine.pump();app.store.mark(room);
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
