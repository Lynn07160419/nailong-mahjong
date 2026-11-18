// Fit four separate discard areas to the space the table actually has.
// Reserve several rows so tiles do not jump in size after every turn.
export const TILE_RATIO=11/8;
export function riverLayout(width,height,counts={},compact=false){
  const padding=compact?8:12,gap=compact?8:12,tileGap=2;
  const availableWidth=Math.max(1,width-padding*2),availableHeight=Math.max(1,height-padding*2);
  const compass=compact?56:80;
  const reserve=compact?12:18;
  const horizontal=Math.max(reserve,counts.top||0,counts.bottom||0);
  const vertical=Math.max(reserve,counts.left||0,counts.right||0);
  let best=null;
  for(let centerColumns=4;centerColumns<=12;centerColumns++){
    for(let sideColumns=2;sideColumns<=6;sideColumns++){
      const centerRows=Math.ceil(horizontal/centerColumns),sideRows=Math.ceil(vertical/sideColumns);
      const widthLimit=(availableWidth-2*gap-(centerColumns+2*sideColumns-3)*tileGap)/(centerColumns+2*sideColumns);
      const centerLimit=(availableHeight-compass-2*gap-2*(centerRows-1)*tileGap)/(2*centerRows*TILE_RATIO);
      const sideLimit=(availableHeight-(sideRows-1)*tileGap)/(sideRows*TILE_RATIO);
      const tile=Math.floor(Math.min(compact&&width<800?40:64,widthLimit,centerLimit,sideLimit)*2)/2;
      if(!best||tile>best.tile)best={tile,centerColumns,sideColumns,centerRows,sideRows};
    }
  }
  best.tile=Math.max(1,best.tile);
  // A nearly empty river starts close to the centre, instead of reserving a
  // whole row of invisible tiles between the first discard and the compass.
  const visibleCenterColumns=Math.min(best.centerColumns,Math.max(3,counts.top||0,counts.bottom||0));
  const visibleSideColumns=Math.min(best.sideColumns,Math.max(1,counts.left||0,counts.right||0));
  return {...best,compass,gap,tileGap,padding,
    centerWidth:visibleCenterColumns*best.tile+(visibleCenterColumns-1)*tileGap,
    sideWidth:visibleSideColumns*best.tile+(visibleSideColumns-1)*tileGap};
}

let observer;
function fit(element){
  if(!element.isConnected||!element.clientWidth||!element.clientHeight)return;
  const rivers=[...element.querySelectorAll('.river')];
  const counts=Object.fromEntries(rivers.map(r=>[r.dataset.position,r.children.length]));
  const layout=riverLayout(element.clientWidth,element.clientHeight,counts,document.documentElement.classList.contains('short'));
  const values={
    'river-tile':layout.tile,'river-center-width':layout.centerWidth,'river-side-width':layout.sideWidth,
    'river-compass':layout.compass,'river-gap':layout.gap,'river-padding':layout.padding,'river-tile-gap':layout.tileGap
  };
  for(const [key,value] of Object.entries(values))element.style.setProperty('--'+key,value+'px');
  for(const river of rivers){
    const horizontal=['top','bottom'].includes(river.dataset.position);
    river.style.setProperty('--river-columns',Math.max(1,Math.min(river.children.length,horizontal?layout.centerColumns:layout.sideColumns)));
  }
}
export function observeRivers(element){
  observer?.disconnect();
  if(!element)return;
  fit(element);
  observer??=new ResizeObserver(entries=>{for(const entry of entries)fit(entry.target);});
  observer.observe(element);
}
