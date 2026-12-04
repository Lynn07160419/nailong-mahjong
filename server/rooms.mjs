import { randomBytes,randomInt,timingSafeEqual } from 'node:crypto';
import { mkdirSync,readFileSync,writeFileSync,renameSync,existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {createEngine,normalizeSettings} from './engines.mjs';
import {BotWorkerPool} from './bot-worker-pool.mjs';
import { chooseBotAction } from './bots.mjs';
import {isBotLevel} from '../game/bot-levels.js';
import {syncRoundReview,analyzeDecision,recordDecision,adviceFor} from './coach.mjs';
import {completedReplay,replayInfo} from './replay.mjs';

const safeToken=(a,b)=>typeof a==='string'&&typeof b==='string'&&/^[a-f0-9]{64}$/.test(a)&&/^[a-f0-9]{64}$/.test(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const nickname=value=>{
  if(typeof value!=='string')throw new Error('请填写昵称');
  const name=Array.from(value.replace(/[\x00-\x1f\x7f]/g,'').trim()).slice(0,16).join('');
  if(!name)throw new Error('请填写昵称');return name;
};
export class RoomStore {
  constructor({dataDir,now=()=>Date.now(),turnMs=60000,responseMs=15000,botThinkMs=900,offlineMs=8000}={}){
    this.rooms=new Map();this.quarantined=[];this.botPool=new BotWorkerPool();this.botPending=new Set();this.botResults=[];this.closed=false;this.now=now;this.turnMs=turnMs;this.responseMs=responseMs;
    this.botThinkMs=botThinkMs;this.offlineMs=offlineMs;
    this.file=dataDir?resolve(dataDir,'rooms.json'):null;
    if(dataDir)mkdirSync(dataDir,{recursive:true,mode:0o700});
    if(this.file&&existsSync(this.file)){
      const data=JSON.parse(readFileSync(this.file,'utf8'));
      if(data.version!==1)throw new Error('不支持的房间存档版本');
      this.quarantined=data.quarantined||[];
      for(const saved of data.rooms){
        if(this.now()-saved.updatedAt>86400000)continue;
        const {engine,...room}=saved;
        room.players=room.players.map(p=>p?{...p,online:Boolean(p.bot),reviewing:false}:null);
        try{room.settings=normalizeSettings(room.mode,{...room.settings,botLevel:room.settings?.botLevel??'high'});room.engine=engine?createEngine(room.mode,{saved:engine}):null;}catch(error){this.quarantined.push({...saved,quarantineReason:error.message});continue;}
        room.deadline=null;room.botDeadline=null;room.offlineDeadline=null;this.rooms.set(room.code,room);
      }
    }
  }
  save(){
    if(!this.file)return;
    const rooms=[...this.rooms.values()].map(({engine,...room})=>({...room,players:room.players.map(p=>p?{...p,online:false}:null),engine:engine?.export()||null}));
    writeFileSync(this.file+'.tmp',JSON.stringify({version:1,rooms,quarantined:this.quarantined}),{mode:0o600});renameSync(this.file+'.tmp',this.file);
  }
  public(room,seat){
    let game;try{game=room.engine?.view(seat)||null;}catch(error){if(error.name!=='McrCoreError')throw error;room.engine.pause(error);this.mark(room);game=room.engine.view(seat);}
    if(game&&['settlement','finished'].includes(game.phase))game.advice=adviceFor(room,seat);
    if(game)game.replay=replayInfo(room.engine);
    const privateResponse=game?.phase==='reaction'&&!game.options.length;
    if(privateResponse){game.phase='waiting';game.turn=null;}
    return {code:room.code,mode:room.mode,settings:room.settings,host:room.host,you:seat,revision:room.revision,deadline:privateResponse?null:room.deadline,serverTime:this.now(),
      players:room.players.map((p,i)=>p?{seat:i,name:p.name,online:p.online,ready:p.ready,bot:Boolean(p.bot),auto:Boolean(p.auto),reviewing:Boolean(p.reviewing)}:null),
      game};
  }
  mark(room){if(room.engine?.phase!=='settlement')for(const p of room.players)if(p)p.reviewing=false;syncRoundReview(room);room.revision++;room.updatedAt=this.now();this.updateDeadline(room);this.save();}
  updateDeadline(room){
    if(!room.engine||['finished','paused'].includes(room.engine.phase)||!room.players.some(p=>p&&!p.bot&&p.online)){room.deadline=null;room.botDeadline=null;room.offlineDeadline=null;return;}
    if(room.engine.phase==='settlement'&&room.players.some(p=>p&&!p.bot&&p.online&&p.reviewing)){room.deadline=null;return;}
    if(room.decision!==room.engine.decisionKey||!room.deadline){
      room.decision=room.engine.decisionKey;
      room.deadline=this.now()+(room.engine.phase==='reaction'?this.responseMs:room.engine.phase==='settlement'?90000:this.turnMs);
      room.botDeadline=this.now()+this.botThinkMs;
      // A disconnected human gets a short grace period, then the bot plays the move.
      room.offlineDeadline=this.now()+this.offlineMs;
    }
  }
  create(name,mode,settings={}){
    const roomSettings=normalizeSettings(mode,settings);
    if(mode==='mcr'&&process.env.MCR_CREATE_ENABLED==='false')throw new Error('国标暂不接受新房间，已有对局可以继续');
    if(this.rooms.size>=64){
      // Abandoned tables must not lock everyone out: recycle the stalest room nobody is connected to.
      const idle=[...this.rooms.values()].filter(r=>!r.players.some(p=>p&&!p.bot&&p.online)&&this.now()-r.updatedAt>=600000).sort((a,b)=>a.updatedAt-b.updatedAt)[0];
      if(!idle)throw new Error('当前房间已满，请稍后再试');
      this.rooms.delete(idle.code);
    }
    const normalized=nickname(name);let code;do{code=String(randomInt(100000,1000000));}while(this.rooms.has(code));
    const player={name:normalized,token:randomBytes(32).toString('hex'),online:true,ready:false};
    const room={code,mode,settings:roomSettings,host:0,players:[player,null,null,null],engine:null,revision:0,createdAt:this.now(),updatedAt:this.now(),deadline:null,decision:null};
    this.rooms.set(code,room);this.mark(room);return {room,seat:0,token:player.token};
  }
  join(code,name){
    const room=this.rooms.get(String(code));if(!room)throw new Error('房间不存在，请检查六位房间号');
    if(room.engine)throw new Error('这桌已经开始，请用原来的浏览器重连');
    const seat=room.players.indexOf(null);if(seat<0)throw new Error('房间已满，四位奶友都到齐了');
    const player={name:nickname(name),token:randomBytes(32).toString('hex'),online:true,ready:false};
    room.players[seat]=player;this.mark(room);return {room,seat,token:player.token};
  }
  resume(code,token){
    const room=this.rooms.get(String(code));if(!room)throw new Error('房间已结束或已过期');
    const seat=room.players.findIndex(p=>p&&!p.bot&&safeToken(p.token,token));if(seat<0)throw new Error('重连凭证失效，请重新加入');
    room.players[seat].online=true;room.players[seat].reviewing=false;this.mark(room);return {room,seat,token:room.players[seat].token};
  }
  disconnect(code,seat){const room=this.rooms.get(code);if(!room||!room.players[seat]||room.players[seat].bot)return;room.players[seat].online=false;room.players[seat].reviewing=false;this.mark(room);if(room.engine&&room.deadline)room.offlineDeadline=this.now()+this.offlineMs;}
  getReplay(code,seat,id){
    const room=this.rooms.get(code),player=room?.players[seat];
    if(!player||player.bot)throw new Error('请先加入房间');
    const replay=typeof id==='string'?completedReplay(room.engine,id):null;
    if(!replay)throw new Error('这局还没打完，或已经没有这局的记录');
    if(room.engine.phase==='settlement'&&id===room.engine.roundKey&&room.engine.options(seat).some(o=>o.kind==='continue')){player.reviewing=true;this.mark(room);}
    return {...replay,names:room.players.map(p=>p?.name||''),you:seat};
  }
  command(code,seat,message){
    const room=this.rooms.get(code);if(!room||!room.players[seat])throw new Error('请先加入房间');
    const player=room.players[seat];
    if(player.bot)throw new Error('机器人座位由系统控制');
    if(message.type==='replay-close'){
      player.reviewing=false;
    }else if(message.type==='seat'){
      if(room.engine)throw new Error('请在开局前选择座位');
      const target=message.seat;
      if(!Number.isInteger(target)||target<0||target>3)throw new Error('请选择有效座位');
      if(target===seat)return room;
      if(room.players[target])throw new Error('这个座位已经有人了，请选择空位');
      room.players[target]=player;room.players[seat]=null;player.ready=false;
      if(room.host===seat)room.host=target;
    }else if(message.type==='ready'){
      if(room.engine)throw new Error('牌局已经开始');player.ready=Boolean(message.ready);
    }else if(message.type==='bot-level'){
      if(seat!==room.host)throw new Error('由房主选择机器人难度');
      if(room.engine)throw new Error('请在开局前选择机器人难度');
      if(!isBotLevel(message.level))throw new Error('机器人难度请选择低、中或高');
      if(room.settings.botLevel!==message.level){
        room.settings.botLevel=message.level;
        for(const [i,p] of room.players.entries())if(p&&i!==room.host)p.ready=false;
      }
    }else if(message.type==='start'){
      if(seat!==room.host)throw new Error('由房主开始对局');
      if(room.engine)throw new Error('对局已经开始');
      if(room.players.some((p,i)=>p&&i!==seat&&(!p.online||!p.ready)))throw new Error('请等已入座的玩家上线并准备后再开始');
      for(const p of room.players)if(p){p.auto=false;p.timeouts=0;}
      room.players=room.players.map((p,i)=>p||{name:['奶娃机器人','奶狗机器人','奶鸡机器人','奶蛋机器人'][i],bot:true,token:null,online:true,ready:true});
      room.engine=createEngine(room.mode,{names:room.players.map(p=>p.name),...room.settings});
    }else if(message.type==='action'){
      if(!room.engine)throw new Error('对局尚未开始');
      if(player.reviewing&&message.choice==='continue')throw new Error('先关闭复盘，再开始下一局');
      try{
        const view=room.engine.view(seat),review=syncRoundReview(room);
        const observation=message.decision===view.decision?analyzeDecision(view,seat,message.choice):null;
        room.engine.action(seat,message);recordDecision(review,seat,observation);
        player.timeouts=0;player.auto=false;
      }catch(error){if(error.name!=='McrCoreError')throw error;room.engine.pause(error);this.mark(room);throw new Error('计分异常，本房间已暂停，牌局已保留');}
    }else if(message.type==='autoflower'){
      if(room.mode!=='mcr'||!room.engine)throw new Error('仅国标对局支持补花设置');
      try{room.engine.setAutoFlowers(seat,message.enabled);}catch(error){if(error.name!=='McrCoreError')throw error;room.engine.pause(error);this.mark(room);throw new Error('计分异常，本房间已暂停，牌局已保留');}
    }else if(message.type==='auto'){
      if(!room.engine||room.engine.phase==='finished')throw new Error('对局中才能托管');
      player.auto=Boolean(message.enabled);player.timeouts=0;
      if(player.auto)room.botDeadline=this.now()+this.botThinkMs;
    }else if(message.type==='rematch'){
      if(seat!==room.host||room.engine?.phase!=='finished')throw new Error('对局结束后由房主再开一场');
      room.engine=null;room.players=room.players.map(p=>p?.bot?null:p);for(const p of room.players)if(p){p.ready=false;p.auto=false;p.timeouts=0;}
    }else if(message.type==='leave'){
      const active=room.engine&&room.engine.phase!=='finished';
      const remainingHumans=room.players.filter((p,i)=>i!==seat&&p&&!p.bot);
      if(active&&remainingHumans.length){
        if(message.confirmed!==true)throw new Error('还有真人在对局，请再次确认退出，座位将由机器人接管');
        room.players[seat]={name:player.name+'（托管）',bot:true,token:null,online:true,ready:true};
        if(room.host===seat)room.host=room.players.findIndex(p=>p&&!p.bot&&p.online);
        if(room.host<0)room.host=room.players.findIndex(p=>p&&!p.bot);
        // The decision can stay the same when its human actor becomes a bot.
        room.botDeadline=this.now()+this.botThinkMs;
      }else if(active){
        this.rooms.delete(room.code);
      }else{
        if(room.engine){room.engine=null;room.players=room.players.map(p=>p?.bot?null:p);for(const p of room.players)if(p)p.ready=false;}
        room.players[seat]=null;if(seat===room.host)room.host=room.players.findIndex(Boolean);
        if(room.host<0)this.rooms.delete(room.code);
      }
    }else throw new Error('未知操作');
    this.mark(room);return room;
  }
  robot(room,seat,any=false){const p=room.players[seat];return Boolean(p&&!(p.reviewing&&p.online&&room.engine?.phase==='settlement')&&(p.bot||p.auto||(any&&!p.online)));}
  close(){this.closed=true;this.botPool.close();}
  tick(){
    const changed=[];
    for(const result of this.botResults.splice(0)){
      const room=this.rooms.get(result.code);
      if(!room?.engine||room.engine.decisionKey!==result.decision||!this.robot(room,result.seat,true)||!room.players.some(p=>p&&!p.bot&&p.online))continue;
      if(result.error?.name==='McrCoreError'){room.engine.pause(result.error);this.mark(room);changed.push(room.code);continue;}
      const action=result.action||result.fallback;
      try{if(action&&room.engine.options(result.seat).some(o=>o.id===action.choice)){
        room.engine.action(result.seat,action);
        this.mark(room);changed.push(room.code);
      }}catch(error){if(error.name!=='McrCoreError')throw error;room.engine.pause(error);this.mark(room);changed.push(room.code);}
    }
    for(const room of this.rooms.values()){
      try{
      if(!room.players.some(p=>p&&!p.bot&&p.online)&&this.now()-room.updatedAt>86400000){this.rooms.delete(room.code);this.save();continue;}
      const botDue=room.botDeadline!=null&&room.botDeadline<=this.now(),offlineDue=room.offlineDeadline!=null&&room.offlineDeadline<=this.now();
      if(room.engine&&(botDue||offlineDue)){
        const decision=room.engine.decisionKey;let moved=false;
        for(let seat=0;seat<4;seat++){
          if(room.engine.decisionKey!==decision)break;
          // Auto-play humans keep the score sheet on screen for the grace period before the next round starts.
          const p=room.players[seat],settling=room.engine.phase==='settlement';
          const robot=p&&((botDue&&(p.bot||(p.auto&&!settling)))||(offlineDue&&!p.bot&&(!p.online||(p.auto&&settling))));
          if(!robot||(settling&&p.reviewing&&p.online)||!room.engine.options(seat).length)continue;
          if(room.mode==='mcr'){
            const key=`${room.code}:${decision}:${seat}`;
            if(!this.botPending.has(key)){
              const view=room.engine.view(seat),o=view.options.find(o=>o.kind==='win')||view.options.find(o=>o.kind==='flower')||view.options.find(o=>o.kind==='pass')||view.options.find(o=>o.kind==='continue')||view.options.filter(o=>o.kind==='discard').at(-1)||view.options[0];
              const fallback=o?{decision,choice:o.id}:null;this.botPending.add(key);
              this.botPool.request(view,seat,room.settings.botLevel).then(action=>{if(!this.closed)this.botResults.push({code:room.code,decision,seat,action,fallback});},error=>{if(!this.closed)this.botResults.push({code:room.code,decision,seat,error,fallback});}).finally(()=>this.botPending.delete(key));
            }
            continue;
          }
          const action=chooseBotAction(room.engine.view(seat),seat,room.settings.botLevel);
          if(action){room.engine.action(seat,action);moved=true;}
        }
        if(botDue)room.botDeadline=null;if(offlineDue)room.offlineDeadline=null;
        if(moved){this.mark(room);changed.push(room.code);}
      }
      if(room.deadline&&room.deadline<=this.now()&&room.engine){
        // Two missed decisions in a row switch an online player to auto-play so the table keeps moving.
        if(!['settlement','finished','paused'].includes(room.engine.phase))for(let seat=0;seat<4;seat++){const p=room.players[seat];if(p&&!p.bot&&p.online&&!p.auto&&room.engine.options(seat).length){p.timeouts=(p.timeouts||0)+1;if(p.timeouts>=2)p.auto=true;}}
        room.engine.timeout();room.deadline=null;this.mark(room);changed.push(room.code);}
      }catch(error){if(error.name!=='McrCoreError')throw error;room.engine.pause(error);this.mark(room);changed.push(room.code);}
    }
    return changed;
  }
}
