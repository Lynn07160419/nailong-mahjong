import {randomBytes} from 'node:crypto';
import {writeFileSync,existsSync,mkdirSync,chmodSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {join,dirname} from 'node:path';
import {makeTrafficCredential} from '../server/traffic-auth.mjs';

const {values}=parseArgs({options:{'data-dir':{type:'string'},'credentials-output':{type:'string'},origin:{type:'string'}}});
if(!values['data-dir']||!values['credentials-output']||!values.origin?.startsWith('https://'))throw new Error('Provide --data-dir, --credentials-output and HTTPS --origin');
const file=join(values['data-dir'],'traffic/admin-auth.json');
if(existsSync(file))throw new Error('Credential already exists; refusing to replace it');
const password=randomBytes(24).toString('base64url'),config=await makeTrafficCredential(password);
mkdirSync(dirname(file),{recursive:true,mode:0o700});
writeFileSync(values['credentials-output'],`奶家麻将统计后台\n\n网址：${values.origin}/\n访问密码：${password}\n\n请保存此文件。密码不要发给玩家，游戏入口仍为 http://39.96.206.228:8444/ 。\n`,{mode:0o600,flag:'wx'});
writeFileSync(file,JSON.stringify(config)+'\n',{mode:0o600,flag:'wx'});chmodSync(file,0o600);
console.log('Stats login credential created. Password saved only in the specified private file.');
