import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateMcr,MCR_PATTERNS,mcrPayments,mcrDistance,McrCoreError} from '../server/mcr-score.mjs';
import {fixtures,k} from './mcr-fixtures.mjs';
import {compactCodes,sortCodes} from '../game/tiles.js';
const byName=name=>fixtures.find(f=>f.name===name).args;
const evaluate=(name,extra={})=>evaluateMcr({...byName(name),...extra});
const names=r=>r.patterns.map(p=>p.name);
test('MCR: independent examples cover all 81 named patterns and published values',()=>{
 assert.equal(fixtures.length,81);assert.equal(new Set(fixtures.map(f=>f.name)).size,81);
 assert.deepEqual(new Set(fixtures.map(f=>f.name)),new Set(MCR_PATTERNS.filter(p=>p.id<=81).map(p=>p.name)));
 for(const f of fixtures){const r=evaluateMcr(f.args),p=r.patterns?.find(p=>p.name===f.name);assert(p,`${f.name}: ${JSON.stringify(r)}`);assert.equal(p.points,f.points,f.name);
  assert.deepEqual(r.winningGroups.flatMap(g=>g.tiles).sort(sortCodes),[...f.args.concealed,f.args.winningTile].sort(sortCodes),`${f.name}: selected scoring groups must match concealed tiles`);
 }
});
test('MCR: eight qualifying points exclude flowers; payments are additive and conserved',()=>{
 const args={concealed:compactCodes('m123123p456s678p8'),winningTile:'p8'};const r=evaluateMcr({...args,flowers:3});
 assert(r.complete);assert.equal(r.qualifyingPoints,6);assert.equal(r.legal,false);assert.equal(r.totalFanPoints,r.qualifyingPoints+3);
 for(const from of [null,1]){const pays=mcrPayments(0,from,10);assert.equal(pays.reduce((n,p)=>n+p.amount,0),from===null?54:34);assert.equal(pays.length,3);}
 assert.throws(()=>mcrPayments(0,null,7),McrCoreError);
});
test('MCR WMO 2014: concealed kongs 8, mixed kong 6, additions with three/four kongs',()=>{
 assert.equal(evaluate('双暗杠').patterns.find(p=>p.name==='双暗杠').total,8);
 const mixed=evaluate('双暗杠',{melds:k('m2222!','p4444')});assert.equal(mixed.patterns.find(p=>p.id===82).points,6);assert(!names(mixed).includes('暗杠'));assert(!names(mixed).includes('明杠'));
 const three=evaluate('三杠',{melds:k('m1111!','p2222!','s3333')});assert(names(three).includes('双暗杠'));
 const four=evaluate('四杠',{melds:k('m1111!','p2222!','s3333','z4444')});assert(names(four).includes('双暗杠'));
});
test('MCR WMO 2014: closed special self draw is four points, not the MIL one-point treatment',()=>{
 for(const name of ['四暗刻','七对','十三幺','全不靠','七星不靠','九莲宝灯']){const r=evaluate(name,{selfDraw:true});assert(names(r).includes('不求人'),name);assert(!names(r).includes('自摸'),name);assert(!names(r).includes('门前清'),name);}
 assert(names(evaluate('黑一色')).includes('清一色'));
 const half=evaluateMcr({concealed:compactCodes('s222333444666z6'),winningTile:'z6'});assert(names(half).includes('黑一色'));assert(names(half).includes('混一色'));
 assert(names(evaluate('清幺九')).includes('双同刻'));
});
test('MCR exclusions, ambiguity and special forms preserve the best scoring decomposition',()=>{
 for(const [name,excluded] of [['大三元',['双箭刻','箭刻']],['大四喜',['三风刻','碰碰和']],['连七对',['七对','清一色']],['全大',['大于五','无字']],['全小',['小于五','无字']],['一色四同顺',['一色三同顺','一般高']],['十三幺',['全带幺','单调将']]]){
  const r=evaluate(name);for(const n of excluded)assert(!names(r).includes(n),`${name} excludes ${n}`);
 }
 const ambiguous=evaluate('一色四同顺');assert(names(ambiguous).includes('一色四同顺'));assert.equal(ambiguous.winningGroups.filter(g=>g.kind==='顺子').length,4);
 for(const name of ['七对','十三幺','全不靠','七星不靠','组合龙'])assert.equal(mcrDistance(byName(name).concealed).shanten,0,name);
 const knitted=evaluateMcr({concealed:compactCodes('m147p258s36z11122'),winningTile:'s9'});assert(names(knitted).includes('组合龙'));assert(!names(knitted).some(n=>['边张','坎张','单调将'].includes(n)));
});
test('MCR event context: flower replacement is self draw, never kong win; public last copy and final wall are exact',()=>{
 const r=evaluate('杠上开花',{drawSource:'flower'});assert(!names(r).includes('杠上开花'));assert(names(r).includes('自摸'));
 assert(!names(evaluate('和绝张',{publicBeforeWin:['p2','p2']})).includes('和绝张'));
 assert(!names(evaluate('妙手回春',{wallRemaining:1})).includes('妙手回春'));
 assert(!names(evaluate('海底捞月',{wallRemaining:1})).includes('海底捞月'));
 assert(!names(evaluate('抢杠和',{robKong:false})).includes('抢杠和'));
 for(const z of ['z5','z6','z7']){const r=evaluateMcr({concealed:compactCodes('m123p456s789z22').concat([z,z]),winningTile:z});assert(names(r).includes('箭刻'),z);}
 assert.throws(()=>evaluateMcr({concealed:compactCodes('m111123456789z1'),winningTile:'m1'}),McrCoreError);
 assert.equal(evaluateMcr({...byName('清龙'),winningTile:'z2'}).complete,false);
});
