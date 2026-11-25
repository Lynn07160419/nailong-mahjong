import {randomBytes,scrypt as scryptCallback,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {readFileSync} from 'node:fs';

const scrypt=promisify(scryptCallback),COOKIE='__Host-nai-stats',LIFETIME=7*86400000;
const hash=value=>createHash('sha256').update(value).digest('hex');
export async function makeTrafficCredential(password){
  const salt=randomBytes(16).toString('hex');
  return {version:1,salt,passwordHash:(await scrypt(password,salt,32)).toString('hex')};
}
export class TrafficAuth{
  constructor({file,config,db,now=()=>Date.now()}){
    this.config=config||JSON.parse(readFileSync(file,'utf8'));this.db=db;this.now=now;this.attempts=new Map();this.busy=false;
    if(this.config.version!==1||!/^[a-f0-9]{32}$/.test(this.config.salt)||!/^[a-f0-9]{64}$/.test(this.config.passwordHash))throw new Error('Invalid stats credential');
    db.exec('CREATE TABLE IF NOT EXISTS admin_sessions(token_hash TEXT PRIMARY KEY,expires INTEGER NOT NULL) STRICT');
  }
  token(req){return (req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';}
  authenticated(req){
    const token=this.token(req);if(!/^[\w-]{43}$/.test(token))return false;
    return Boolean(this.db.prepare('SELECT 1 FROM admin_sessions WHERE token_hash=? AND expires>?').get(hash(token),this.now()));
  }
  async login(password,ip){
    const now=this.now();
    for(const [key,value] of this.attempts)if(value.until<=now)this.attempts.delete(key);
    const attempts=this.attempts.get(ip)||{count:0,until:now+600000};
    if(attempts.count>=5||(!this.attempts.has(ip)&&this.attempts.size>=2048))return {status:429};
    if(this.busy)return {status:503};
    attempts.count++;this.attempts.set(ip,attempts);this.busy=true;
    try{
      const actual=await scrypt(password,this.config.salt,32);
      if(!timingSafeEqual(actual,Buffer.from(this.config.passwordHash,'hex')))return {status:401};
      this.attempts.delete(ip);
      const token=randomBytes(32).toString('base64url');
      this.db.exec('BEGIN IMMEDIATE');
      try{
        this.db.prepare('DELETE FROM admin_sessions WHERE expires<=?').run(now);
        this.db.prepare('INSERT INTO admin_sessions VALUES (?,?)').run(hash(token),now+LIFETIME);
        this.db.exec('DELETE FROM admin_sessions WHERE token_hash IN (SELECT token_hash FROM admin_sessions ORDER BY expires DESC LIMIT -1 OFFSET 64)');
        this.db.exec('COMMIT');
      }catch(error){this.db.exec('ROLLBACK');throw error;}
      return {status:204,cookie:`${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${LIFETIME/1000}`};
    }finally{this.busy=false;}
  }
  logout(req){
    this.db.prepare('DELETE FROM admin_sessions WHERE token_hash=?').run(hash(this.token(req)));
    return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
  }
}
