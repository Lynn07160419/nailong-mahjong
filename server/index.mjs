import http from 'node:http';
import { createReadStream,realpathSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve,extname,sep } from 'node:path';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer,WebSocket } from 'ws';
import { RoomStore } from './rooms.mjs';
import {TrafficStore,collectVisit} from './traffic.mjs';
import {createTrafficAdmin} from './traffic-admin.mjs';
import {TrafficAuth} from './traffic-auth.mjs';

const EMOTES=14;
const ROOT=resolve(fileURLToPath(new URL('..',import.meta.url)));
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2','.mp3':'audio/mpeg','.zip':'application/zip','.md':'text/plain; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8'};
export function createMahjongServer({dataDir=process.env.DATA_DIR||resolve(ROOT,'.data'),basePath=process.env.BASE_PATH||'',turnMs=60000,responseMs=15000,maxMessages=60,botThinkMs=900,tickMs=250,trustLocalProxy=process.env.TRUST_LOCAL_PROXY==='1',statsAuthFile=process.env.STATS_AUTH_FILE,statsPublicOrigin=process.env.STATS_PUBLIC_ORIGIN||''}={}){
  const base=basePath.replace(/\/$/,'');
  const store=new RoomStore({dataDir,turnMs,responseMs,botThinkMs});
  let traffic=null;
  try{traffic=new TrafficStore({dataDir});}catch(error){console.error('Traffic unavailable:',error.message);}
  let statsAuth=null;
  if(statsAuthFile&&traffic)try{statsAuth=new TrafficAuth({file:statsAuthFile,db:traffic.db});}catch(error){console.error('Stats login unavailable:',error.message);}
  const adminServer=createTrafficAdmin(traffic,{auth:statsAuth,publicOrigin:statsPublicOrigin});
  const sessions=new Map();
  const send=(socket,data)=>{if(socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify(data));};
  const broadcast=code=>{const room=store.rooms.get(code);if(!room)return;for(const [socket,s] of sessions)if(s.code===code)send(socket,{type:'state',room:store.public(room,s.seat)});};
  const server=http.createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost');
      let path=decodeURIComponent(url.pathname);
      if(base&&path===base){res.writeHead(308,{Location:base+'/'});return res.end();}
      if(base&&!path.startsWith(base+'/')){res.writeHead(404);return res.end();}
      path=path.slice(base.length)||'/';
      if(path==='/api/health'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify({ok:true,version:'3.5.0'}));}
      if(path==='/api/visits')return await collectVisit(req,res,{traffic,base,trustLocalProxy});
      if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
      if(path==='/')path='/index.html';
      const voiceFile=/^\/assets\/audio\/voice-v1\/(chi|pong|kong|hu|zimo)\.mp3$/.test(path)||/^\/assets\/audio\/voice-ja-v1\/(chi|pong|kong|riichi|hu|zimo)\.mp3$/.test(path);
      const allowed=voiceFile||['/index.html','/catalog.html','/app.js','/styles.css','/DESIGN.md','/RULES.md','/manifest.webmanifest','/assets/nailong-mahjong-assets.zip'].includes(path)||/^\/game\/[a-z0-9-]+\.(js|css|svg)$/.test(path)||/^\/assets\/tiles\/[a-z0-9.-]+\.(png|svg|json|webp)$/.test(path)||/^\/assets\/ui\/[a-z0-9-]+\.(webp|png)$/.test(path);
      if(!allowed&&!/^\/assets\/fonts\/[a-z0-9-]+\.woff2$/.test(path)){res.writeHead(404);return res.end('未找到页面');}
      const file=resolve(ROOT,'.'+path);if(!file.startsWith(ROOT+sep)){res.writeHead(403);return res.end();}
      const info=await stat(file);if(!info.isFile())throw new Error('Not a file');
      const headers={'Content-Type':MIME[extname(file)]||'application/octet-stream','Content-Length':info.size,'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Cache-Control':path.startsWith('/assets/fonts/')||voiceFile?'public, max-age=31536000, immutable':path.startsWith('/assets/tiles/')?'public, max-age=86400':'no-cache'};
      if(path.endsWith('.html'))headers['Content-Security-Policy']="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; frame-ancestors 'none'";
      res.writeHead(200,headers);if(req.method==='HEAD')return res.end();createReadStream(file).pipe(res);
    }catch{res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end('未找到页面');}
  });
  const wss=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false});
  server.on('upgrade',(req,socket,head)=>{
    let valid=false;
    try{valid=new URL(req.url,'http://localhost').pathname===base+'/ws'&&(!req.headers.origin||new URL(req.headers.origin).host===req.headers.host);}catch{}
    if(!valid||wss.clients.size>=256){socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');socket.destroy();return;}
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));
  });
  wss.on('connection',socket=>{
    socket.alive=true;socket.on('pong',()=>socket.alive=true);
    let windowAt=Date.now(),count=0;
    socket.on('message',raw=>{
      let message;
      try{
        message=JSON.parse(raw.toString());if(!message||typeof message!=='object')throw new Error('无效请求');
        if(Date.now()-windowAt>10000){windowAt=Date.now();count=0;}if(++count>maxMessages)throw new Error('操作太快，请稍后再试');
        let s=sessions.get(socket);
        if(['create','join','resume'].includes(message.type)){
          if(s)throw new Error('你已经在房间里');
          const joined=message.type==='create'?store.create(message.nickname,message.mode,message.settings):message.type==='join'?store.join(message.code,message.nickname):store.resume(message.code,message.token);
          // A refreshed tab owns the same seat; an older socket cannot keep issuing actions.
          for(const [old,other] of sessions)if(other.code===joined.room.code&&other.seat===joined.seat){sessions.delete(old);send(old,{type:'replaced',message:'这个座位已在另一个页面连接'});old.close(4001,'reconnected');}
          s={code:joined.room.code,seat:joined.seat};sessions.set(socket,s);
          send(socket,{type:'session',code:s.code,seat:s.seat,token:joined.token});
          send(socket,{type:'ack',requestId:message.requestId,revision:joined.room.revision});broadcast(s.code);
        }else if(message.type==='replay'){
          if(!s)throw new Error('请先创建或加入房间');
          const replay=store.getReplay(s.code,s.seat,message.id);
          send(socket,{type:'ack',requestId:message.requestId,replay});broadcast(s.code);
        }else if(message.type==='emote'){
          if(!s)throw new Error('请先创建或加入房间');
          const id=message.id;if(!Number.isInteger(id)||id<0||id>=EMOTES)throw new Error('没有这个表情');
          if(Date.now()-(socket.emoteAt||0)<1200)throw new Error('表情发得太快啦');socket.emoteAt=Date.now();
          for(const [other,o] of sessions)if(o.code===s.code)send(other,{type:'emote',seat:s.seat,id});
          send(socket,{type:'ack',requestId:message.requestId});
        }else{
          if(!s)throw new Error('请先创建或加入房间');
          const updated=store.command(s.code,s.seat,message);
          if(message.type==='seat')s.seat=message.seat;
          send(socket,{type:'ack',requestId:message.requestId,revision:updated.revision});
          if(message.type==='leave'){sessions.delete(socket);send(socket,{type:'left'});}
          broadcast(s.code);
        }
      }catch(error){send(socket,{type:'error',requestId:message?.requestId,message:error.message||'操作失败'});}
    });
    socket.on('close',()=>{const s=sessions.get(socket);sessions.delete(socket);if(s){store.disconnect(s.code,s.seat);broadcast(s.code);}});
    socket.on('error',()=>{});
  });
  const ticker=setInterval(()=>{try{for(const code of store.tick())broadcast(code);}catch(error){console.error('Room tick:',error.message);}},tickMs);
  const heartbeat=setInterval(()=>{for(const socket of wss.clients){if(!socket.alive){socket.terminate();continue;}socket.alive=false;socket.ping();}},15000);
  ticker.unref();heartbeat.unref();
  const close=async()=>{store.close();clearInterval(ticker);clearInterval(heartbeat);for(const socket of wss.clients)socket.terminate();await Promise.all([new Promise(done=>wss.close(done)),new Promise(done=>server.close(done)),new Promise(done=>adminServer.close(done))]);traffic?.close();};
  return {server,store,wss,traffic,adminServer,close};
}

if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
  const app=createMahjongServer();const port=Number(process.env.PORT||4173),host=process.env.HOST||'0.0.0.0',base=(process.env.BASE_PATH||'').replace(/\/$/,'');
  if(process.env.STATS_ADMIN_PORT){
    app.adminServer.on('error',error=>console.error('Traffic admin unavailable:',error.code));
    app.adminServer.listen(Number(process.env.STATS_ADMIN_PORT),'127.0.0.1',()=>console.log(`Traffic admin: http://127.0.0.1:${process.env.STATS_ADMIN_PORT}/`));
  }
  app.server.listen(port,host,()=>{
    console.log(`Local: http://127.0.0.1:${port}${base}/`);
    if(host==='0.0.0.0')for(const info of Object.values(networkInterfaces()).flat())if(info.family==='IPv4'&&!info.internal)console.log(`Network: http://${info.address}:${port}${base}/`);
  });
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{app.store.save();app.close().then(()=>process.exit(0));});
}
