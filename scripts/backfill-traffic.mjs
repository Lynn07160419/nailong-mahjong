import {createReadStream,readdirSync} from 'node:fs';
import {createGunzip} from 'node:zlib';
import {createInterface} from 'node:readline';
import {parseArgs} from 'node:util';
import {join} from 'node:path';
import {TrafficStore} from '../server/traffic.mjs';
import {parseLegacyVisit} from '../server/traffic-legacy.mjs';

const {values}=parseArgs({options:{'data-dir':{type:'string'},'log-dir':{type:'string',default:'/var/log/nginx'},host:{type:'string',default:'39.96.206.228'}}});
if(!values['data-dir'])throw new Error('Provide --data-dir; run once before the first traffic-enabled release starts');
const store=new TrafficStore({dataDir:values['data-dir']});
try{
  if(store.meta('legacy_imported_at'))console.log(JSON.stringify({alreadyImported:true,summary:store.summary()}));
  else{
    const files=readdirSync(values['log-dir']).filter(name=>/^access\.log(?:\.\d+(?:\.gz)?)?$/.test(name)).sort();
    if(!files.length)throw new Error('No access logs found');
    const visits=[],occurrences=new Map();
    for(const file of files){
      const input=createReadStream(join(values['log-dir'],file));
      const stream=file.endsWith('.gz')?input.pipe(createGunzip()):input;
      input.on('error',error=>stream.destroy(error));
      for await(const line of createInterface({input:stream,crlfDelay:Infinity})){
        const visit=parseLegacyVisit(line,{host:values.host});if(!visit||visit.at>=Number(store.meta('live_since')))continue;
        // Identical log lines can represent two real reloads within one second.
        const fingerprint=store.hash(line),ordinal=(occurrences.get(fingerprint)||0)+1;
        occurrences.set(fingerprint,ordinal);visits.push({...visit,id:`${fingerprint}:${ordinal}`});
      }
    }
    console.log(JSON.stringify({...store.importLegacy(visits),summary:store.summary()}));
  }
}finally{store.close();}
