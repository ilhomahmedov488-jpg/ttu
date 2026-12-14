'use strict';
const el=id=>document.getElementById(id);
const show=message=>{el('notice').textContent=message};
async function call(action,data){
 const r=await fetch('/api/session/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Schedule-Admin':'1'},body:JSON.stringify(data)});
 const b=await r.json();
 if(!r.ok)throw Error(b.error||'Не удалось войти.');
 return b;
}
async function submit(button,run){button.disabled=true;try{show('');await run();}catch(e){show(e.message||'Не удалось войти.');}finally{button.disabled=false;}}
const boot=el('bootstrap');
if(boot)boot.onclick=()=>submit(boot,async()=>{await call('bootstrap',{});location.replace('/admin');});
const form=el('login');
if(form){
 const key=new URLSearchParams(location.hash.slice(1)).get('activate');
 if(key){
  history.replaceState(null,'',location.pathname+location.search);
  form.hidden=true;el('activate').hidden=false;
  el('claim').onclick=()=>submit(el('claim'),async()=>{
   const r=await call('claim',{invitation:key});
   el('activate').hidden=true;el('done').hidden=false;
   el('activatedEmail').textContent=r.email;
   el('newCode').textContent=r.code;
  });
  el('copy').onclick=()=>submit(el('copy'),async()=>{await navigator.clipboard.writeText(el('newCode').textContent);show('Код скопирован.');});
 }
 form.onsubmit=e=>{e.preventDefault();void submit(form.querySelector('button'),async()=>{
  await call('login',{email:el('email').value,code:el('code').value});
  location.replace('/admin');
 });};
}
