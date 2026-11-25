import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,statSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import {gzipSync} from 'node:zlib';
import http from 'node:http';
import {TrafficStore,canonicalIP,requestIP,beijingDay} from '../server/traffic.mjs';
import {parseLegacyVisit} from '../server/traffic-legacy.mjs';
import {createMahjongServer} from '../server/index.mjs';
import {recordPageOpen} from '../game/visits.js';

test('traffic: reloads count separately; IPs deduplicate across days and survive a restart',()=>{
  const dir=mkdtempSync(join(tmpdir(),'nai-traffic-'));let store;
  try{
    let now=Date.parse('2026-11-25T15:59:59Z');store=new TrafficStore({dataDir:dir,now:()=>now});
    for(const id of ['one','two','three'])assert(store.record({id,ip:'203.0.113.1'}));
    assert(!store.record({id:'three',ip:'203.0.113.1'}));
    store.record({id:'four',ip:'2001:0db8:0:0:0:0:0:1'});
    assert.deepEqual(store.summary().today,{day:'2026-11-25',opens:4,ips:2});
    now+=1000;assert.equal(beijingDay(now),'2026-11-26');
    store.record({id:'five',ip:'::ffff:203.0.113.1'});store.record({id:'six',ip:'2001:db8::1'});
    const expected=store.summary();assert.deepEqual(expected.today,{day:'2026-11-26',opens:2,ips:2});
    assert.equal(expected.total.opens,6);assert.equal(expected.total.ips,2);assert.equal(expected.history[1].ips,2);
    store.close();store=new TrafficStore({dataDir:dir,now:()=>now});assert.deepEqual(store.summary(),expected);
    store.record({id:'seven',ip:'203.0.113.1'});assert.equal(store.summary().total.ips,2);
    assert.equal(statSync(join(dir,'traffic')).mode&0o777,0o700);
    assert.equal(statSync(join(dir,'traffic/visits.sqlite')).mode&0o777,0o600);
    store.close();store=null;
    const bytes=readFileSync(join(dir,'traffic/visits.sqlite'));assert(!bytes.includes('203.0.113.1'));assert(!bytes.includes('2001:db8'));
    unlinkSync(join(dir,'traffic/ip-hmac.key'));
    assert.throws(()=>new TrafficStore({dataDir:dir}),/key is missing/);
  }finally{store?.close();rmSync(dir,{recursive:true,force:true});}
});

test('traffic: forwarded IP is only trusted from the configured local proxy',()=>{
  const req=(peer,real,forwarded)=>({socket:{remoteAddress:peer},headers:{'x-real-ip':real,'x-forwarded-for':forwarded}});
  assert.equal(requestIP(req('203.0.113.4','203.0.113.2','203.0.113.3'),true),'203.0.113.4');
  assert.equal(requestIP(req('127.0.0.1','203.0.113.2'),false),'127.0.0.1');
  assert.equal(requestIP(req('::ffff:127.0.0.1','203.0.113.2'),true),'203.0.113.2');
  assert.equal(requestIP(req('127.0.0.1','invalid','203.0.113.3'),true),'127.0.0.1');
  assert.equal(canonicalIP('::ffff:cb00:7104'),'203.0.113.4');assert.equal(canonicalIP('unknown'),null);
});

test('traffic: historic import is atomic, excludes the live period, and cannot double count',()=>{
  const now=Date.parse('2026-11-25T12:00:00Z'),s=new TrafficStore({now:()=>now});
  try{
    const rows=[{id:'log1',ip:'203.0.113.1',at:now-86400000},{id:'log2',ip:'203.0.113.2',at:now-1000}];
    assert.throws(()=>s.importLegacy([...rows,{id:'bad',ip:'oops',at:now-1}]));assert.equal(s.summary().total.opens,0);assert.equal(s.meta('legacy_imported_at'),undefined);
    assert.equal(s.importLegacy([...rows,{id:'after',ip:'203.0.113.3',at:now}]).imported,2);
    assert.equal(s.importLegacy(rows).alreadyImported,true);
    s.record({id:'live1',ip:'203.0.113.1'});s.record({id:'live2',ip:'203.0.113.3'});
    const report=s.summary();assert.equal(report.total.opens,4);assert.equal(report.total.ips,3);assert.equal(report.legacyOpens,2);
    assert.equal(report.today.ips,3);assert.equal(report.history.length,14);assert.equal(report.history.at(-1).opens,0);
  }finally{s.close();}
});

const log=(ip='203.0.113.5',path='/game/app.js',ref='http://39.96.206.228:8444/',ua='Mozilla/5.0 Chrome/142.0',status=200)=>`${ip} - - [24/Nov/2026:23:59:59 +0800] "GET ${path} HTTP/1.1" ${status} 100 "${ref}" "${ua}"`;
test('traffic: backfill reads normal and gzip logs, counts same-second reloads and runs only once',()=>{
  assert.equal(parseLegacyVisit(log()).at,Date.parse('2026-11-24T15:59:59Z'));
  assert(parseLegacyVisit(log('203.0.113.5','/mahjong/game/app.js','https://39.96.206.228/mahjong/',undefined,304)));
  assert.equal(parseLegacyVisit(log(undefined,'/assets/tiles/dot-1.webp')),null);
  assert.equal(parseLegacyVisit(log(undefined,undefined,'http://39.96.206.228:8444/catalog.html')),null);
  assert.equal(parseLegacyVisit(log(undefined,undefined,undefined,'Mozilla/5.0 HeadlessChrome')),null);
  assert.equal(parseLegacyVisit(log(undefined,undefined,undefined,undefined,500)),null);
  const dir=mkdtempSync(join(tmpdir(),'nai-traffic-import-'));
  try{
    writeFileSync(join(dir,'access.log'),log()+'\n'+log()+'\n');
    writeFileSync(join(dir,'access.log.2.gz'),gzipSync(log('203.0.113.6')+'\n'));
    const run=()=>JSON.parse(execFileSync(process.execPath,['scripts/backfill-traffic.mjs','--data-dir',dir,'--log-dir',dir],{encoding:'utf8'}));
    const first=run();assert.equal(first.imported,3);assert.equal(first.summary.total.ips,2);
    const second=run();assert(second.alreadyImported);assert.equal(second.summary.total.opens,3);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('traffic: browser delivery retries retain the same ID, a fresh page gets a new ID',async()=>{
  const ids=[];let attempt=0;
  const ok=await recordPageOpen({wait:async()=>{},fetchImpl:async(url,options)=>{
    ids.push(JSON.parse(options.body).id);attempt++;
    if(attempt===1)throw new Error('connection lost after commit');
    return {ok:attempt===3,status:attempt===3?204:503};
  }});
  assert(ok);assert.equal(new Set(ids).size,1);assert.match(ids[0],/^[a-f0-9]{32}$/);
  await recordPageOpen({fetchImpl:async(url,options)=>{ids.push(JSON.parse(options.body).id);return {ok:true,status:204};}});
  assert.notEqual(ids[3],ids[0]);
});

for(const base of ['', '/mahjong'])test(`traffic HTTP ${base||'/'}: count only page reports, protect statistics, reject forgery`,async()=>{
  const app=createMahjongServer({dataDir:null,basePath:base,trustLocalProxy:true});
  try{
    app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
    app.adminServer.listen(0,'127.0.0.1');await once(app.adminServer,'listening');
    const origin=`http://127.0.0.1:${app.server.address().port}`,url=origin+base;
    const admin=`http://127.0.0.1:${app.adminServer.address().port}`;
    const headers={'Content-Type':'application/json',Origin:origin,Referer:url+'/?room=123456','X-Real-IP':'203.0.113.20'};
    const post=(id,more={})=>fetch(url+'/api/visits',{method:'POST',headers:{...headers,...more},body:JSON.stringify({id})});
    for(const path of ['/','/game/app.js','/game/visits.js','/assets/ui/naidan.webp','/api/health'])assert.equal((await fetch(url+path)).status,200);
    assert.equal((await fetch(url+'/',{method:'HEAD'})).status,200);assert.equal(app.traffic.summary().total.opens,0);
    assert.equal((await post('a'.repeat(32))).status,204);assert.equal((await post('a'.repeat(32))).status,204);
    assert.equal((await post('b'.repeat(32))).status,204);assert.equal((await post('c'.repeat(32),{'X-Real-IP':'203.0.113.21'})).status,204);
    assert.deepEqual([app.traffic.summary().total.opens,app.traffic.summary().total.ips],[3,2]);
    assert.equal((await post('d'.repeat(32),{Origin:'http://evil.test'})).status,403);
    assert.equal((await post('d'.repeat(32),{Referer:url+'/catalog.html'})).status,403);
    assert.equal((await post('bad-id')).status,400);
    assert.equal((await fetch(url+'/api/visits')).status,405);
    assert.equal((await fetch(url+'/api/visits',{method:'POST',headers,body:JSON.stringify({id:'d'.repeat(32),ip:'203.0.113.8'})})).status,400);
    assert.equal((await fetch(url+'/api/visits',{method:'POST',headers,body:'x'.repeat(1024)})).status,413);
    for(const path of ['/api/traffic','/server/traffic-admin.html','/.data/traffic/visits.sqlite','/admin.js'])assert.equal((await fetch(url+path)).status,404);
    assert.equal((await fetch(admin+'/')).status,200);
    const spoofedStatus=await new Promise((resolve,reject)=>{http.get(admin+'/api/traffic',{headers:{Host:'evil.test'}},res=>{res.resume();resolve(res.statusCode);}).on('error',reject);});
    assert.equal(spoofedStatus,403);
    const report=await (await fetch(admin+'/api/traffic')).json();assert.equal(report.total.opens,3);assert.equal(report.total.ips,2);assert(!JSON.stringify(report).includes('203.0.113'));
    assert.equal((await post('f'.repeat(32),{Referer:origin+'/'})).status,204);
    const old=app.traffic.record;app.traffic.record=()=>{throw new Error('disk full');};
    assert.equal((await post('e'.repeat(32))).status,503);assert.equal((await fetch(url+'/api/health')).status,200);app.traffic.record=old;
  }finally{await app.close();}
});
