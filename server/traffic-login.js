const form=document.getElementById('login'),error=document.getElementById('error');
form.addEventListener('submit',async event=>{
  event.preventDefault();const button=form.querySelector('button');button.disabled=true;error.textContent='';
  try{
    const response=await fetch('api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:form.elements.password.value}),cache:'no-store'});
    if(response.ok){form.reset();location.replace('./');return;}
    error.textContent=response.status===429?'试得有点多，请过 10 分钟再登录。':response.status===401?'密码不对，请检查后重试。':'暂时连不上后台，请稍后重试。';
  }catch{error.textContent='网络没有连上，请稍后重试。';}
  finally{button.disabled=false;}
});
