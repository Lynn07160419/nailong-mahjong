import test from 'node:test';
import assert from 'node:assert/strict';
import Majiang from '@kobalab/majiang-core';
import {doraFromIndicator,chineseLabel} from '../game/labels.js';
import {RiichiGame} from '../server/riichi.mjs';

test('宝牌指示对应实际宝牌：数牌、风牌、三元牌均正确循环',()=>{
  for(const [indicator,dora] of Object.entries({m9:'m1',p2:'p3',s9:'s1',z1:'z2',z4:'z1',z5:'z6',z6:'z7',z7:'z5'}))assert.equal(doraFromIndicator(indicator),dora);
});
test('开杠即时公开新宝牌，重连保留；对局中不泄露里宝牌',()=>{
  const g=new RiichiGame(),m=g.game._model;m.player_id=[0,1,2,3];m.lunban=0;
  m.shoupai=m.shoupai.map(()=>Majiang.Shoupai.fromString('m258p258s258z1123'));
  m.shoupai[0]=Majiang.Shoupai.fromString('m1111p234567s789z1');m.shan._baopai=['p9'];
  g.game._status='zimo';g.game._reply=[];
  assert.deepEqual(g.view(0).dora,['p9']);assert.equal(g.view(0).summary,null);assert.equal(g.view(0).ura,undefined);
  g.action(0,{decision:g.decisionKey,choice:'kan:m1111'});
  assert.equal(g.view(0).dora.length,2);
  const restored=new RiichiGame({saved:g.export()});assert.deepEqual(restored.view(0).dora,g.view(0).dora);
  for(const seat of [1,2,3])assert.deepEqual(restored.view(seat).dora,g.view(0).dora);
});
test('结算宝牌与对局指示一致，番种和流局原因用中文显示',()=>{
  const g=new RiichiGame(),m=g.game._model,seat=m.player_id[m.lunban];
  g.game._diyizimo=false;m.shoupai[m.lunban]=Majiang.Shoupai.fromString('m123456p123s789z11');m.shan._baopai=['m4'];
  assert.equal(doraFromIndicator(g.view(seat).dora[0]),'m5');
  g.action(seat,{decision:g.decisionKey,choice:'tsumo'});
  assert(g.view(seat).summary.yaku.some(y=>y.name==='宝牌'&&y.fan===1));
  assert(g.view(seat).summary.yaku.some(y=>y.name==='门清自摸'));
  for(const [raw,label] of Object.entries({'ダブル立直':'双立直','裏ドラ':'里宝牌','緑一色':'黑一色','四槓散了':'四杠流局','場風 東':'场风 东','翻牌 發':'役牌 发财'}))assert.equal(chineseLabel(raw),label);
});
