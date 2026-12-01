// Authenticated REST calls to the configured Supabase project. No privileged key is used here.
let cloudConfig, cloudSession;
const sessionKey='opportunity-radar-session:'+location.pathname;
async function cloudSetup(){
 if(cloudConfig)return;
 cloudConfig=await(await fetch('./feedback-config.json')).json();
 try{cloudSession=JSON.parse(localStorage.getItem(sessionKey))}catch{cloudSession=null}
 const box=document.querySelector('#cloud-auth');
 box.innerHTML='<p id="cloud-account" hidden></p><p id="cloud-status" class="muted" role="status"></p><form id="cloud-login"><p><label>邮箱 <input name="email" type="email" required autocomplete="username"></label></p><p><label>密码 <input name="password" type="password" required autocomplete="current-password"></label></p><button type="submit">登录</button></form><button type="button" id="cloud-logout" hidden>退出登录</button>';
 cloudIdentity();
 document.querySelector('#cloud-login').onsubmit=async e=>{
  e.preventDefault();const form=e.target;
  try{
   if(!cloudConfig.enabled)throw Error('线上反馈尚未配置，暂不能登录或保存');
   const r=await fetch(cloudConfig.url+'/auth/v1/token?grant_type=password',{method:'POST',
    headers:{apikey:cloudConfig.key,'Content-Type':'application/json'},
    body:JSON.stringify({email:form.email.value,password:form.password.value})});
   form.password.value='';if(!r.ok)throw Error('登录失败，请检查账号或服务配置');
   cloudSession=await r.json();cloudSession.saved_at=Date.now();localStorage.setItem(sessionKey,JSON.stringify(cloudSession));await load();
  }catch(err){document.querySelector('#cloud-status').textContent=err.message}
 };
 document.querySelector('#cloud-logout').onclick=async()=>{
  try{const headers=await cloudHeaders();const r=await fetch(cloudConfig.url+'/auth/v1/logout?scope=local',{method:'POST',headers});if(!r.ok)throw Error('退出失败，请重试');localStorage.removeItem(sessionKey);cloudSession=null;await load()}catch(error){document.querySelector('#cloud-status').textContent=error.message}
 };

}
function cloudIdentity(){
 document.querySelector('#cloud-login').hidden=!!cloudSession;
 document.querySelector('#cloud-logout').hidden=!cloudSession;
 const account=document.querySelector('#cloud-account');account.hidden=!cloudSession;account.textContent=cloudSession?.user?.email||'已登录账号';
}
async function cloudHeaders(){
 if(!cloudConfig.enabled)throw Error('线上反馈服务尚未配置，评价未保存');
 if(!cloudSession)throw Error('请登录后评价，当前尚未同步');
 if(Date.now()>(cloudSession.saved_at||0)+(cloudSession.expires_in-60)*1000){
  const r=await fetch(cloudConfig.url+'/auth/v1/token?grant_type=refresh_token',{method:'POST',
   headers:{apikey:cloudConfig.key,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:cloudSession.refresh_token})});
  if(!r.ok){localStorage.removeItem(sessionKey);cloudSession=null;throw Error('登录已过期，请重新登录')}
  cloudSession=await r.json();cloudSession.saved_at=Date.now();localStorage.setItem(sessionKey,JSON.stringify(cloudSession));
 }
 return {apikey:cloudConfig.key,Authorization:'Bearer '+cloudSession.access_token,'Content-Type':'application/json'};
}
const incomeWire={'待尝试':null,'已尝试':'喜欢','不感兴趣':'不喜欢但有用','已失效':'无用'};
function incomeValue(rating){return Object.keys(incomeWire).find(key=>incomeWire[key]===rating)}
async function cloudRead(state,localMedia=false){
 await cloudSetup();
 state.incomeUnavailable=true;
 state.income_states={};
 if(!localMedia){state.feedbackUnavailable=true;for(const item of state.media)item.rating=null;}
 try{
  const headers=await cloudHeaders();
  const membership=await fetch(cloudConfig.url+'/rest/v1/feedback_users?select=user_id',{headers});
  if(!membership.ok)throw Error('登录权限检查失败，请刷新重试');
  if(!(await membership.json()).some(x=>x.user_id===cloudSession.user.id))throw Error('账号已登录，但尚未获准使用私有反馈，请完成账号绑定');
  const r=await fetch(cloudConfig.url+'/rest/v1/media_feedback?select=media_id,rating',{headers,cache:'no-store'});
  if(!r.ok)throw Error('评价同步失败，请检查登录权限后重试');
  for(const row of await r.json()){
   if(row.media_id.startsWith('income:')){const value=incomeValue(row.rating);if(value)state.income_states[row.media_id]=value}
   else if(!localMedia){const m=state.media.find(x=>x.id===row.media_id);if(m)m.rating=row.rating}
  }
  state.incomeUnavailable=false;
  if(!localMedia)state.feedbackUnavailable=false;
  document.querySelector('#cloud-status').textContent='评价已自动同步';
 }catch(error){document.querySelector('#cloud-status').textContent=error.message}finally{cloudIdentity()}
}
async function cloudRate(id,rating){
 if(id.startsWith('income:')){
  if(!Object.hasOwn(incomeWire,rating))throw Error('未知机会状态');
  rating=incomeWire[rating];
 }
 await cloudSetup();const headers=await cloudHeaders();
 const r=await fetch(cloudConfig.url+'/rest/v1/media_feedback?on_conflict=user_id,media_id',{method:'POST',
  headers:{...headers,Prefer:'resolution=merge-duplicates,return=representation'},
  body:JSON.stringify({user_id:cloudSession.user.id,media_id:id,rating})});
 if(!r.ok)throw Error('评价同步失败（HTTP '+r.status+'），本次未确认保存，请重试');
 const rows=await r.json();
 if(rows.length!==1||rows[0].rating!==rating)throw Error('服务器未确认该评价，请重试');
}

let lastAutoSync=0;
async function cloudAutoSync(){if(typeof state!=='undefined'&&state&&document.visibilityState!=='hidden'&&Date.now()-lastAutoSync>15000){lastAutoSync=Date.now();try{await load()}catch(error){document.querySelector('#cloud-status').textContent='自动同步失败，请检查网络'}}}
window.addEventListener('focus',cloudAutoSync);document.addEventListener('visibilitychange',cloudAutoSync);
