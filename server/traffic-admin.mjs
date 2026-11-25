import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {isLoopback,requestIP} from './traffic.mjs';

const ROOT=new URL('../',import.meta.url);
export function createTrafficAdmin(traffic,{auth=null,publicOrigin=''}={}){
  return http.createServer(async(req,res)=>{
    const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"};
    const end=(status,body='',type='text/plain; charset=utf-8')=>{res.writeHead(status,{...headers,'Content-Type':type});res.end(req.method==='HEAD'?'':body);};
    try{
      if(!isLoopback(req.socket.remoteAddress))return end(403);
      const viaPublicProxy=Boolean(req.headers['x-stats-public']);
      const host=new URL(`http://${req.headers.host}`).hostname;
      if(viaPublicProxy){
        if(req.headers['x-stats-public']!=='1'||!publicOrigin||req.headers.host!==new URL(publicOrigin).host||req.headers['x-forwarded-proto']!=='https')return end(403);
        if(!auth)return end(503,'统计登录暂时不可用');
      }else if(!['localhost','127.0.0.1','[::1]'].includes(host))return end(403);
      const path=new URL(req.url,'http://localhost').pathname;
      if(viaPublicProxy&&['/api/login','/api/logout'].includes(path)){
        if(req.method!=='POST')return end(405);
        if(req.headers.origin!==publicOrigin)return end(403);
        if(path==='/api/logout'){res.setHeader('Set-Cookie',auth.logout(req));return end(204);}
        if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return end(415);
        if(Number(req.headers['content-length'])>1024)return end(413);
        let body='',size=0;
        for await(const chunk of req){size+=chunk.length;if(size>1024)return end(413);body+=chunk.toString();}
        let data;try{data=JSON.parse(body);}catch{return end(400);}
        if(typeof data?.password!=='string'||data.password.length<1||data.password.length>128)return end(400);
        const result=await auth.login(data.password,requestIP(req,true));
        if(result.cookie)res.setHeader('Set-Cookie',result.cookie);
        if(result.status===429)res.setHeader('Retry-After','600');
        return end(result.status);
      }
      if(!['GET','HEAD'].includes(req.method))return end(405);
      const loggedIn=!viaPublicProxy||auth.authenticated(req);
      if(path==='/api/traffic'){
        if(!loggedIn)return end(401);
        if(!traffic)return end(503,'统计暂时不可用');
        return end(200,JSON.stringify(traffic.summary()),'application/json; charset=utf-8');
      }
      const file=path==='/'?(loggedIn?'server/traffic-admin.html':'server/traffic-login.html'):path==='/admin.js'?'server/traffic-admin.js':path==='/login.js'?'server/traffic-login.js':path==='/game/fonts.css'?'game/fonts.css':/^\/assets\/fonts\/[a-z0-9-]+\.woff2$/.test(path)?path.slice(1):null;
      if(!file)return end(404);
      const type=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'font/woff2';
      let body=await readFile(new URL(file,ROOT));
      if(file==='server/traffic-admin.html'&&viaPublicProxy)body=body.toString().replace('<!--logout-->','<button id="logout" type="button">退出登录</button>');
      return end(200,body,type);
    }catch{return end(500,'统计暂时不可用，请稍后刷新');}
  });
}
