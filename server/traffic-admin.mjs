import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {isLoopback} from './traffic.mjs';

const ROOT=new URL('../',import.meta.url);
export function createTrafficAdmin(traffic){
  return http.createServer(async(req,res)=>{
    const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"};
    const end=(status,body='',type='text/plain; charset=utf-8')=>{res.writeHead(status,{...headers,'Content-Type':type});res.end(req.method==='HEAD'?'':body);};
    try{
      const host=new URL(`http://${req.headers.host}`).hostname;
      if(!isLoopback(req.socket.remoteAddress)||!['localhost','127.0.0.1','[::1]'].includes(host))return end(403);
      if(!['GET','HEAD'].includes(req.method))return end(405);
      const path=new URL(req.url,'http://localhost').pathname;
      if(path==='/api/traffic'){
        if(!traffic)return end(503,'统计暂时不可用');
        return end(200,JSON.stringify(traffic.summary()),'application/json; charset=utf-8');
      }
      const file=path==='/'?'server/traffic-admin.html':path==='/admin.js'?'server/traffic-admin.js':path==='/game/fonts.css'?'game/fonts.css':/^\/assets\/fonts\/[a-z0-9-]+\.woff2$/.test(path)?path.slice(1):null;
      if(!file)return end(404);
      const type=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'font/woff2';
      return end(200,await readFile(new URL(file,ROOT)),type);
    }catch{return end(500,'统计暂时不可用，请稍后刷新');}
  });
}
