import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {RecordedVoicePlayer,VOICE_PACKS,voiceLanguageForMode} from '../game/recorded-voice.js';
import {createMahjongServer} from '../server/index.mjs';

const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
  const played=[],fetches=[],active=[];let enabled=true,now=0;
  const context={state:'running',decodeAudioData:async data=>data,createBufferSource(){
    return {playbackRate:{value:1},detune:{value:0},connect(){},disconnect(){},
      start(){played.push(this);},stop(){this.stopped=true;}};
  }};
  const player=new RecordedVoicePlayer({context,destination:{},enabled:()=>enabled,now:()=>now,onActive:v=>active.push(v),fetchAudio:async url=>{
    fetches.push(url.pathname);return {ok:true,arrayBuffer:async()=>url.pathname};
  }});
  return {player,played,fetches,active,context,setEnabled:v=>enabled=v,setNow:v=>now=v};
}
test('报牌按顺序播放原录音，双响不会互相打断，重复播放复用已下载的音频',async()=>{
  const f=fixture();f.player.play('hu');f.player.play('hu');f.player.play('zimo');await flush();
  assert.equal(f.played.length,1);assert(f.played[0].buffer.endsWith('/hu.mp3'));
  f.played[0].onended();await flush();assert.equal(f.played.length,2);
  f.played[1].onended();await flush();assert.equal(f.played.length,3);assert(f.played[2].buffer.endsWith('/zimo.mp3'));
  for(const source of f.played){assert.equal(source.playbackRate.value,1);assert.equal(source.detune.value,0);}
  f.played[2].onended();await flush();assert.equal(f.active.at(-1),false);
  assert.equal(f.fetches.filter(p=>p.endsWith('/hu.mp3')).length,1);
});
test('关语音、切到后台或离桌时停止当前录音并清空队列，加载迟到也不会突然播报',async()=>{
  const f=fixture();f.player.play('hu');f.player.play('zimo');await flush();
  f.setEnabled(false);f.player.stop();assert(f.played[0].stopped);await flush();assert.equal(f.played.length,1);
  f.player.play('pong');await flush();assert.equal(f.played.length,1);
  const late=fixture();let resolveFetch;
  late.player.fetchAudio=()=>new Promise(resolve=>resolveFetch=resolve);
  late.player.play('kong');await flush();late.player.stop();
  resolveFetch({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)});await flush();assert.equal(late.played.length,0);
  late.player.play('kong');await flush();assert.equal(late.played.length,1);late.player.stop();
});
test('失效录音、超时事件和暂停的音频设备不阻塞后续操作，也不会补播旧报牌',async()=>{
  const f=fixture();let failures=1;
  f.player.fetchAudio=async()=>{if(failures--)throw new Error('offline');return {ok:true,arrayBuffer:async()=>new ArrayBuffer(1)};};
  f.player.play('chi');await flush();assert.equal(f.played.length,0);
  f.player.play('chi');await flush();assert.equal(f.played.length,1);f.player.stop();
  const late=fixture();let resolveFetch;late.player.fetchAudio=()=>new Promise(resolve=>resolveFetch=resolve);
  late.player.play('pong');await flush();late.setNow(9000);resolveFetch({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)});await flush();assert.equal(late.played.length,0);
  late.context.state='suspended';late.player.play('pong');await flush();assert.equal(late.played.length,0);
  late.player.play('constructor');late.player.play('unknown');assert.equal(late.player.queue.length,0);
});
test('日麻使用日语含立直，川麻国标使用普通话，同名报牌不会串用缓存',async()=>{
  const f=fixture();
  f.player.preload(voiceLanguageForMode('riichi'));await flush();
  assert.equal(f.fetches.length,6);assert(f.fetches.every(p=>p.includes('/voice-ja-v1/')));
  f.player.play('riichi',voiceLanguageForMode('riichi'));await flush();
  assert(f.played[0].buffer.endsWith('/voice-ja-v1/riichi.mp3'));f.player.stop();
  f.player.play('hu',voiceLanguageForMode('riichi'));await flush();
  assert(f.played[1].buffer.endsWith('/voice-ja-v1/hu.mp3'));f.player.stop();
  for(const mode of ['sichuan','mcr']){
    f.player.play('hu',voiceLanguageForMode(mode));await flush();
    assert(f.played.at(-1).buffer.endsWith('/voice-v1/hu.mp3'));f.player.stop();
  }
  assert.equal(f.fetches.filter(p=>p.endsWith('/voice-v1/hu.mp3')).length,1);
  assert.equal(f.fetches.filter(p=>p.endsWith('/voice-ja-v1/hu.mp3')).length,1);
  const count=f.played.length;
  for(const language of ['zh','unknown','constructor'])f.player.play('riichi',language);
  await flush();assert.equal(f.played.length,count);
});
test('录音可从根目录和部署子路径下载，使用正确音频类型和缓存，不开放其他文件',async()=>{
  for(const basePath of ['', '/mahjong']){
    const app=createMahjongServer({dataDir:null,basePath});
    try{
      app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
      const base=`http://127.0.0.1:${app.server.address().port}${basePath}`;
      for(const pack of Object.values(VOICE_PACKS))for(const name of Object.values(pack.calls)){
        const path=`assets/audio/${pack.directory}/${name}.mp3`,response=await fetch(`${base}/${path}`);
        assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'audio/mpeg');
        assert.match(response.headers.get('cache-control'),/immutable/);
        assert.deepEqual(Buffer.from(await response.arrayBuffer()),await readFile(new URL('../'+path,import.meta.url)));
      }
      const head=await fetch(`${base}/assets/audio/voice-v1/chi.mp3`,{method:'HEAD'});assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);
      for(const path of ['assets/audio/voice-v1/sources.json','assets/audio/voice-ja-v1/sources.json','assets/audio/voice-v1/not-a-call.mp3','assets/audio/voice-v1/riichi.mp3','assets/audio/voice-ja-v1/not-a-call.mp3','server/index.mjs','.data/rooms.json'])assert.equal((await fetch(`${base}/${path}`)).status,404);
    }finally{await app.close();}
  }
});
