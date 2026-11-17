#include "fan_calculator.h"
#include "shanten.h"
#include <algorithm>
#include <cstring>
using namespace mahjong;
static hand_tiles_t decode(const int *in) {
    hand_tiles_t h{};h.tile_count=in[0];h.pack_count=in[15];
    for(int i=0;i<h.tile_count;i++)h.standing_tiles[i]=in[i+1];
    for(int i=0;i<h.pack_count;i++)h.fixed_packs[i]=in[16+i];
    return h;
}
extern "C" {
const char* mcr_fan_name(int i){return i>=0&&i<FAN_TABLE_SIZE?fan_name<>::text[i]:nullptr;}
int mcr_fan_value(int i){return i>=0&&i<FAN_TABLE_SIZE?fan_value<>::table[i]:0;}
int mcr_fan_count(){return FAN_TABLE_SIZE;}
int mcr_eval(const int *in,int *out){
    calculate_param_t p{};p.hand_tiles=decode(in);p.win_tile=in[20];p.win_flag=in[21];
    p.seat_wind=static_cast<wind_t>(in[22]);p.prevalent_wind=static_cast<wind_t>(in[23]);p.flower_count=in[24];
    fan_table_t fans{};const int total=calculate_fan(&p,&fans);
    std::memset(out,0,128*sizeof(int));out[0]=total;
    if(total>0){for(int i=1;i<FAN_TABLE_SIZE;i++)out[i]=fans[i];
      for(int i=0;i<5;i++)out[90+i]=selected_packs[i];
      for(int i=0;i<9;i++)out[100+i]=selected_knitted[i];}
    return total;
}
int mcr_distance(const int *in,int *out){
    const auto h=decode(in);int best=99;bool combined[256]{};
    using fn=int (*)(const tile_t*,intptr_t,useful_table_t*);
    const fn funcs[]={regular_shanten,seven_pairs_shanten,thirteen_orphans_shanten,honors_and_knitted_tiles_shanten,knitted_straight_shanten};
    for(int i=0;i<5;i++){
      if(h.pack_count&&i>=1&&i<=3)continue;if(h.pack_count>1&&i==4)continue;
      useful_table_t useful{};const int n=funcs[i](h.standing_tiles,h.tile_count,&useful);
      if(n<best){best=n;std::memset(combined,0,sizeof(combined));}
      if(n==best)for(int t=0;t<TILE_TABLE_SIZE;t++)combined[t]=combined[t]||useful[t];
    }
    out[0]=best;for(int i=0;i<34;i++)out[i+1]=combined[standard_tiles<>::all[i]]?standard_tiles<>::all[i]:0;
    return best;
}
}
