import {DatabaseSync} from 'node:sqlite';
import {createHmac,randomBytes} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,existsSync,chmodSync} from 'node:fs';
import {join} from 'node:path';
import {isIP} from 'node:net';

const DAY=86400000;
export const beijingDay=at=>new Date(at+8*3600000).toISOString().slice(0,10);

export function canonicalIP(value){
  if(typeof value!=='string'||!isIP(value))return null;
  if(isIP(value)===4)return value;
  const normalized=new URL(`http://[${value}]/`).hostname.slice(1,-1);
  const mapped=normalized.match(/^::ffff:([\da-f]{1,4}):([\da-f]{1,4})$/i);
  if(mapped){const n=mapped.slice(1).map(x=>parseInt(x,16));return [n[0]>>8,n[0]&255,n[1]>>8,n[1]&255].join('.');}
  return normalized;
}
export const isLoopback=value=>['127.0.0.1','::1'].includes(canonicalIP(value));
export function requestIP(req,trustLocalProxy=false){
  const peer=canonicalIP(req.socket.remoteAddress);
  if(trustLocalProxy&&isLoopback(peer))return canonicalIP(req.headers['x-real-ip'])||peer;
  return peer;
}

export class TrafficStore{
  constructor({dataDir=null,now=()=>Date.now()}={}){
    this.now=now;
    let file=':memory:';
    if(dataDir){
      const dir=join(dataDir,'traffic'),keyFile=join(dir,'ip-hmac.key');
      mkdirSync(dir,{recursive:true,mode:0o700});chmodSync(dir,0o700);
      file=join(dir,'visits.sqlite');
      // A replacement key would count the same historical IP as a new address.
      if(existsSync(file)&&!existsSync(keyFile))throw new Error('Traffic IP key is missing; restore it from backup');
      if(!existsSync(keyFile))writeFileSync(keyFile,randomBytes(32),{mode:0o600,flag:'wx'});
      this.key=readFileSync(keyFile);
      if(this.key.length!==32)throw new Error('Invalid traffic IP key');
      chmodSync(keyFile,0o600);
    }else this.key=randomBytes(32);
    this.db=new DatabaseSync(file,{timeout:1000});
    if(dataDir)chmodSync(file,0o600);
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      PRAGMA cache_size=-2048;
      CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS visits(
        id TEXT PRIMARY KEY, opened_at INTEGER NOT NULL, day TEXT NOT NULL,
        ip_hash TEXT NOT NULL, source TEXT NOT NULL CHECK(source IN ('live','legacy'))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS visits_day_ip ON visits(day,ip_hash);
      CREATE INDEX IF NOT EXISTS visits_ip ON visits(ip_hash);
    `);
    this.db.prepare('INSERT OR IGNORE INTO metadata VALUES (?,?)').run('live_since',String(now()));
    this.insert=this.db.prepare('INSERT OR IGNORE INTO visits VALUES (?,?,?,?,?)');
  }
  hash(value){return createHmac('sha256',this.key).update(value).digest('hex');}
  meta(key){return this.db.prepare('SELECT value FROM metadata WHERE key=?').get(key)?.value;}
  record({id,ip,at=this.now(),source='live'}){
    const address=canonicalIP(ip);
    if(!address||!Number.isSafeInteger(at)||at<0||!['live','legacy'].includes(source)||typeof id!=='string'||!id.length)throw new Error('Invalid visit');
    return this.insert.run(this.hash(`${source}:${id}`),at,beijingDay(at),this.hash(`ip:${address}`),source).changes===1;
  }
  importLegacy(visits){
    this.db.exec('BEGIN IMMEDIATE');
    try{
      if(this.meta('legacy_imported_at')){this.db.exec('ROLLBACK');return {alreadyImported:true,imported:0};}
      const cutoff=Number(this.meta('live_since'));let imported=0;
      for(const visit of visits){
        if(visit.at>=cutoff)continue;
        if(this.record({...visit,source:'legacy'}))imported++;
      }
      this.db.prepare('INSERT INTO metadata VALUES (?,?)').run('legacy_imported_at',String(this.now()));
      this.db.exec('COMMIT');return {alreadyImported:false,imported};
    }catch(error){this.db.exec('ROLLBACK');throw error;}
  }
  summary({at=this.now(),days=14}={}){
    days=Math.min(90,Math.max(1,Math.trunc(Number(days))||14));
    const today=beijingDay(at),start=beijingDay(at-(days-1)*DAY);
    const total=this.db.prepare('SELECT count(*) AS opens,count(DISTINCT ip_hash) AS ips,min(opened_at) AS firstOpenedAt FROM visits').get();
    const daily=this.db.prepare('SELECT count(*) AS opens,count(DISTINCT ip_hash) AS ips FROM visits WHERE day=?').get(today);
    const rows=this.db.prepare('SELECT day,count(*) AS opens,count(DISTINCT ip_hash) AS ips FROM visits WHERE day BETWEEN ? AND ? GROUP BY day ORDER BY day DESC').all(start,today);
    const byDay=new Map(rows.map(row=>[row.day,row]));
    const history=Array.from({length:days},(_,i)=>{const day=beijingDay(at-i*DAY);return {...(byDay.get(day)||{day,opens:0,ips:0})};});
    return {asOf:new Date(at).toISOString(),timezone:'Asia/Shanghai',today:{day:today,...daily},total:{...total},history,
      liveSince:new Date(Number(this.meta('live_since'))).toISOString(),
      legacyImportedAt:this.meta('legacy_imported_at')?new Date(Number(this.meta('legacy_imported_at'))).toISOString():null,
      legacyOpens:this.db.prepare("SELECT count(*) AS n FROM visits WHERE source='legacy'").get().n};
  }
  close(){this.db.close();}
}

export async function collectVisit(req,res,{traffic,base='',trustLocalProxy=false}={}){
  const end=(status)=>{res.writeHead(status,{'Cache-Control':'no-store'});res.end();};
  if(req.method!=='POST'){res.setHeader('Allow','POST');return end(405);}
  try{
    const origin=new URL(req.headers.origin);
    if(!['http:','https:'].includes(origin.protocol)||origin.host!==req.headers.host)return end(403);
    if(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')return end(403);
    if(req.headers.referer){
      const ref=new URL(req.headers.referer);
      // The dedicated public port proxies / to the server's /mahjong/ base.
      if(ref.origin!==origin.origin||!['/','/index.html',base+'/',base+'/index.html'].includes(ref.pathname))return end(403);
    }
  }catch{return end(403);}
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return end(415);
  if(Number(req.headers['content-length'])>128)return end(413);
  let body='',size=0;
  try{
    for await(const chunk of req){size+=chunk.length;if(size>128){end(413);return;}body+=chunk.toString();}
    const data=JSON.parse(body);
    if(!data||typeof data.id!=='string'||!/^[a-f0-9]{32}$/.test(data.id)||Object.keys(data).some(k=>k!=='id'))return end(400);
    if(!traffic)return end(503);
    traffic.record({id:data.id,ip:requestIP(req,trustLocalProxy)});
    return end(204);
  }catch(error){
    if(error instanceof SyntaxError)return end(400);
    console.error('Traffic recording failed:',error.code||error.name);
    return end(503);
  }
}
