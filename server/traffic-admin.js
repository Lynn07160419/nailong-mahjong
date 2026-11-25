const $=id=>document.getElementById(id);
const number=n=>new Intl.NumberFormat('zh-CN').format(n);
const date=at=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(at));
let pending=false;
async function refresh(){
  if(pending)return;pending=true;$('refresh').disabled=true;
  try{
    const response=await fetch('api/traffic',{cache:'no-store'});if(response.status===401){location.replace('./');return;}if(!response.ok)throw new Error();
    const stats=await response.json();
    for(const [id,value] of Object.entries({'today-opens':stats.today.opens,'total-opens':stats.total.opens,'today-ips':stats.today.ips,'total-ips':stats.total.ips}))$(id).textContent=number(value);
    $('status').textContent=`北京时间 ${date(stats.asOf)} 更新，每 30 秒自动刷新`;$('status').classList.remove('error');
    $('coverage').textContent=stats.legacyOpens?`累计从 ${date(stats.total.firstOpenedAt).slice(0,10)} 起。此前的 ${number(stats.legacyOpens)} 次由现存日志补录，可能漏掉使用缓存的打开；${date(stats.liveSince)} 起改为首页打开时记录。`:`从 ${date(stats.liveSince)} 开始记录。`;
    $('daily').replaceChildren(...stats.history.map(row=>{
      const tr=document.createElement('tr');
      for(const text of [row.day,...[row.opens,row.ips].map(number)]){const td=document.createElement('td');td.textContent=text;tr.append(td);}
      return tr;
    }));
  }catch{$('status').textContent='暂时读不到最新数据，请稍后再点刷新。';$('status').classList.add('error');}
  finally{pending=false;$('refresh').disabled=false;}
}
$('refresh').addEventListener('click',refresh);
$('logout')?.addEventListener('click',async()=>{const response=await fetch('api/logout',{method:'POST'});if(response.ok)location.replace('./');else $('status').textContent='退出失败，请稍后重试。';});
setInterval(()=>{if(!document.hidden)refresh();},30000);
refresh();
