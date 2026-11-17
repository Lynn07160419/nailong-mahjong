import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {RoomStore} from '../server/rooms.mjs';

for(const mode of ['riichi','sichuan']){
  test(`${mode}: 中途退出须确认，原手牌分数交给机器人，旧凭证失效并持久保存`,()=>{
    const dir=mkdtempSync(join(tmpdir(),'nai-exit-'));let now=10000;
    try{
      const store=new RoomStore({dataDir:dir,now:()=>now,botThinkMs:900});
      const {room}=store.create('房主',mode);for(let i=1;i<4;i++)store.join(room.code,'朋友'+i);
      for(let i=0;i<4;i++)store.command(room.code,i,{type:'ready',ready:true});store.command(room.code,0,{type:'start'});
      const seat=room.players.findIndex((_,i)=>room.engine.options(i).length),token=room.players[seat].token;
      const before=room.engine.export(),revision=room.revision;
      for(const confirmed of [undefined,false,'true',1])assert.throws(()=>store.command(room.code,seat,{type:'leave',confirmed}),/再次确认/);
      assert.equal(room.revision,revision);assert.deepEqual(room.engine.export(),before);
      room.botDeadline=null;store.command(room.code,seat,{type:'leave',confirmed:true});
      assert.equal(room.players[seat].bot,true);assert.equal(room.players[seat].token,null);
      assert.equal(room.players[room.host].bot,undefined);assert.deepEqual(room.engine.export(),before);
      assert.throws(()=>store.resume(room.code,token),/失效/);
      assert.throws(()=>store.command(room.code,seat,{type:'action'}),/机器人/);
      store.disconnect(room.code,seat);assert.equal(room.players[seat].online,true);
      const restored=new RoomStore({dataDir:dir,now:()=>now});
      assert.equal(restored.rooms.get(room.code).players[seat].bot,true);
      assert.deepEqual(restored.rooms.get(room.code).engine.export(),before);
      now+=901;assert(store.tick().includes(room.code));assert.notDeepEqual(room.engine.export(),before);
    }finally{rmSync(dir,{recursive:true,force:true});}
  });
  test(`${mode}: 其他真人离线也须确认；最后一位真人可以直接退出且不留下纯机器人房间`,()=>{
    const store=new RoomStore(),{room}=store.create('房主',mode),guest=store.join(room.code,'朋友');
    for(const i of [0,1])store.command(room.code,i,{type:'ready',ready:true});store.command(room.code,0,{type:'start'});
    store.disconnect(room.code,1);
    assert.throws(()=>store.command(room.code,0,{type:'leave'}),/再次确认/);
    store.command(room.code,0,{type:'leave',confirmed:true});assert.equal(room.host,1);assert(store.rooms.has(room.code));
    store.resume(room.code,guest.token);store.command(room.code,1,{type:'leave'});assert(!store.rooms.has(room.code));
    const solo=store.create('一个人',mode).room;store.command(solo.code,0,{type:'ready',ready:true});store.command(solo.code,0,{type:'start'});
    store.command(solo.code,0,{type:'leave'});assert.equal(store.rooms.size,0);
  });
}
