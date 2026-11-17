import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';

test('systemd current symlink starts the actual HTTP server',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'nai-startup-'));
 const path=join(dir,'current.mjs');symlinkSync(fileURLToPath(new URL('../server/index.mjs',import.meta.url)),path);
 const child=spawn(process.execPath,[path],{env:{...process.env,DATA_DIR:join(dir,'data'),HOST:'127.0.0.1',PORT:'0'},stdio:['ignore','pipe','pipe']});
 try{
  const output=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('server did not start via symlink')),4000);child.stdout.once('data',data=>{clearTimeout(timer);resolve(data.toString());});child.once('error',error=>{clearTimeout(timer);reject(error);});});
  assert.match(output,/Local: http:\/\/127\.0\.0\.1:/);
 }finally{const exited=once(child,'exit');child.kill('SIGTERM');await exited;rmSync(dir,{recursive:true,force:true});}
});
