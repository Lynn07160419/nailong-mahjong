import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import http from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {TrafficStore} from '../server/traffic.mjs';
import {TrafficAuth,makeTrafficCredential} from '../server/traffic-auth.mjs';
import {createTrafficAdmin} from '../server/traffic-admin.mjs';

const password='test-only-strong-password-not-a-production-key';
test('stats authentication: persistent sessions, expiry, logout revocation, and failed-login limits',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'nai-stats-auth-'));let store;
  try{
    let now=Date.parse('2026-11-25T14:00:00Z');const config=await makeTrafficCredential(password);
    store=new TrafficStore({dataDir:dir});let auth=new TrafficAuth({config,db:store.db,now:()=>now});
    for(let i=0;i<5;i++)assert.equal((await auth.login('wrong','203.0.113.1')).status,401);
    assert.equal((await auth.login(password,'203.0.113.1')).status,429);
    const login=await auth.login(password,'203.0.113.2');assert.equal(login.status,204);
    assert.match(login.cookie,/HttpOnly; Secure; SameSite=Strict/);
    const req={headers:{cookie:login.cookie.split(';')[0]}};assert(auth.authenticated(req));
    assert(!auth.authenticated({headers:{cookie:req.headers.cookie+'forged'}}));
    store.close();store=new TrafficStore({dataDir:dir});auth=new TrafficAuth({config,db:store.db,now:()=>now});
    assert(auth.authenticated(req));auth.logout(req);assert(!auth.authenticated(req));
    const again=await auth.login(password,'203.0.113.2'),session={headers:{cookie:again.cookie.split(';')[0]}};
    now+=7*86400000+1;assert(!auth.authenticated(session));
    assert(!JSON.stringify(store.summary()).includes('token_hash'));
  }finally{store?.close();rmSync(dir,{recursive:true,force:true});}
});

test('public stats HTTP: login required, origin checked, proxy hostname cannot bypass authentication',async()=>{
  const store=new TrafficStore(),config=await makeTrafficCredential(password),auth=new TrafficAuth({config,db:store.db});
  const origin='https://39.96.206.228:8446',server=createTrafficAdmin(store,{auth,publicOrigin:origin});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const call=(path,{method='GET',body='',headers={}}={})=>new Promise((resolve,reject)=>{
    const req=http.request({hostname:'127.0.0.1',port:server.address().port,path,method,headers:{Host:'39.96.206.228:8446','X-Stats-Public':'1','X-Forwarded-Proto':'https','X-Real-IP':'203.0.113.40',Origin:origin,...headers}},res=>{
      let text='';res.on('data',b=>text+=b);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text}));
    });req.on('error',reject);req.end(body);
  });
  try{
    const page=await call('/');assert.equal(page.status,200);assert(page.text.includes('id="login"'));assert(!page.text.includes('id="today-opens"'));
    assert.equal((await call('/api/traffic')).status,401);
    assert.equal((await call('/api/traffic',{headers:{Host:'127.0.0.1'}})).status,403);
    assert.equal((await call('/api/traffic',{headers:{'X-Forwarded-Proto':'http'}})).status,403);
    const submit=(pw,headers={})=>call('/api/login',{method:'POST',body:JSON.stringify({password:pw}),headers:{'Content-Type':'application/json',...headers}});
    assert.equal((await submit(password,{Origin:'https://evil.test'})).status,403);
    assert.equal((await submit('wrong')).status,401);
    const login=await submit(password);assert.equal(login.status,204);const cookie=login.headers['set-cookie'][0].split(';')[0];
    assert.equal((await call('/api/traffic',{headers:{Cookie:cookie}})).status,200);
    const dashboard=await call('/',{headers:{Cookie:cookie}});assert(dashboard.text.includes('id="logout"'));assert(dashboard.text.includes('id="today-opens"'));
    assert.equal((await call('/api/logout',{method:'POST',headers:{Cookie:cookie,Origin:'https://evil.test'}})).status,403);
    assert.equal((await call('/api/logout',{method:'POST',headers:{Cookie:cookie}})).status,204);
    assert.equal((await call('/api/traffic',{headers:{Cookie:cookie}})).status,401);
    for(const path of ['/server/traffic-auth.mjs','/traffic/admin-auth.json','/.data/traffic/visits.sqlite'])assert.equal((await call(path)).status,404);
    assert.equal(store.summary().total.opens,0);
  }finally{await new Promise(done=>server.close(done));store.close();}
});

test('public stats never fall back to unauthenticated access if credentials cannot be loaded',async()=>{
  const store=new TrafficStore(),server=createTrafficAdmin(store,{publicOrigin:'https://39.96.206.228:8446'});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const status=await new Promise((resolve,reject)=>{http.get({hostname:'127.0.0.1',port:server.address().port,path:'/api/traffic',headers:{Host:'39.96.206.228:8446','X-Stats-Public':'1','X-Forwarded-Proto':'https'}},res=>{res.resume();resolve(res.statusCode);}).on('error',reject);});
    assert.equal(status,503);
  }finally{await new Promise(done=>server.close(done));store.close();}
});
