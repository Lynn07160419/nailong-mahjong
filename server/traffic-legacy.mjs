import {canonicalIP} from './traffic.mjs';

const COMBINED=/^(\S+) \S+ \S+ \[([^\]]+)\] "([^"]*)" (\d+) (\S+) "([^"]*)" "([^"]*)"/;
const AUTOMATION=/bot|spider|crawl|headless|lighthouse|phantom|selenium|playwright|curl|wget|python|httpclient/i;
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export function parseLegacyVisit(line,{host='39.96.206.228'}={}){
  const match=line.match(COMBINED);if(!match)return null;
  const [,rawIP,stamp,request,status,,referer,ua]=match;
  const [method,target]=request.split(' ');
  if(method!=='GET'||!['200','304'].includes(status)||!ua.startsWith('Mozilla/')||AUTOMATION.test(ua))return null;
  const ip=canonicalIP(rawIP);if(!ip||['127.0.0.1','::1',host].includes(ip))return null;
  try{
    const path=new URL(target,`http://${host}`).pathname;
    if(!['/game/app.js','/mahjong/game/app.js'].includes(path))return null;
    const ref=new URL(referer);
    if(ref.hostname!==host||!((ref.port==='8444'&&['/','/index.html'].includes(ref.pathname))||['/mahjong/','/mahjong/index.html'].includes(ref.pathname)))return null;
    const time=stamp.match(/^(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/);
    if(!time||!MONTHS.includes(time[2]))return null;
    const [,d,mon,y,h,m,s,sign,oh,om]=time;
    const at=Date.UTC(+y,MONTHS.indexOf(mon),+d,+h,+m,+s)-(sign==='+'?1:-1)*(+oh*60+ +om)*60000;
    return {at,ip};
  }catch{return null;}
}
