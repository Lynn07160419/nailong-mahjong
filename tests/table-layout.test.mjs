import test from 'node:test';
import assert from 'node:assert/strict';
import {riverLayout,TILE_RATIO} from '../game/table-layout.js';

test('弃牌尺寸使用实际桌面空间，开局到十八张保持稳定',()=>{
  const empty=riverLayout(1022,400,{});
  assert(empty.tile>=48,'桌面足够大时不应再把弃牌压到三十多像素');
  for(let n=1;n<=18;n++)assert.equal(riverLayout(1022,400,{top:n,bottom:n,left:n,right:n}).tile,empty.tile);
  assert(empty.centerWidth<riverLayout(1022,400,{top:18}).centerWidth,'少量弃牌应靠近中央，不预留一整行空位');
  const phone=riverLayout(598,213,{},true);
  assert(phone.tile>=28,'手机横屏的早期弃牌应保持可辨认');
  for(let n=1;n<=12;n++)assert.equal(riverLayout(598,213,{top:n,bottom:n,left:n,right:n},true).tile,phone.tile);
  assert(riverLayout(980,394,{},true).tile>=48,'矮的电脑窗口不应使用手机牌面尺寸上限');
});

test('窄屏、横屏和后期密集弃牌均能放在各自区域内',()=>{
  for(const [width,height,compact] of [[1022,400,false],[950,350,false],[980,394,true],[650,230,true],[510,175,true],[350,430,false]]){
    for(const counts of [{top:18,bottom:18,left:18,right:18},{top:27,bottom:23,left:14,right:30},{top:36,bottom:36,left:36,right:36}]){
      const x=riverLayout(width,height,counts,compact),rowHeight=x.tile*TILE_RATIO;
      assert(x.tile>0);
      assert(2*x.sideWidth+x.centerWidth+2*x.gap+2*x.padding<=width);
      const centerHeight=x.centerRows*rowHeight+(x.centerRows-1)*x.tileGap;
      const sideHeight=x.sideRows*rowHeight+(x.sideRows-1)*x.tileGap;
      assert(centerHeight*2+x.compass+2*x.gap+2*x.padding<=height);
      assert(sideHeight+2*x.padding<=height);
    }
  }
});
