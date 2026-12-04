// Local UI verification only: play a real round with the regular engines and bots.
import {createMahjongServer} from '../server/index.mjs';
import {chooseBotAction} from '../server/bots.mjs';
const app=createMahjongServer({dataDir:null,turnMs:3600000,responseMs:3600000,botThinkMs:3600000});
const command=app.store.command.bind(app.store);
app.store.command=(code,seat,message)=>{
  const room=command(code,seat,message);
  if(message.type==='start'&&room.players[seat].name.includes('复盘')){
    let guard=0;
    while(room.engine.phase!=='settlement'&&guard++<1200){
      const actor=[0,1,2,3].find(s=>room.engine.options(s).length);
      room.engine.action(actor,chooseBotAction(room.engine.view(actor),actor,'medium'));
    }
    if(room.engine.phase!=='settlement')throw new Error('Preview round did not finish');
    app.store.mark(room);
  }
  return room;
};
app.server.listen(4175,'127.0.0.1',()=>console.log('Replay UI: http://127.0.0.1:4175/'));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>app.close().then(()=>process.exit(0)));
