const $=id=>document.getElementById(id);
const course=$('course'), excel=$('excel'), pub=$('publish');
let state=null,pending=null,serial=0,busy=false;
const note=m=>{$('status').textContent=m};
const tidy=err=>err instanceof Error?err.message:'Не удалось завершить действие.';
function node(tag,s){const n=document.createElement(tag);if(s)n.textContent=s;return n;}
async function request(path,body){
 const r=await fetch('/api/admin/'+path,body===undefined?{cache:'no-store'}:{method:'POST',
 headers:{'Content-Type':'application/json','X-Schedule-Admin':'1'},body:JSON.stringify(body)});
 const x=await r.json();if(!r.ok)throw new Error(x.error??'Не удалось выполнить запрос.');return x;
}
async function run(fn){if(busy)return;busy=true;enable();try{await fn();}catch(e){note(tidy(e));}finally{busy=false;enable();}}
function enable(){
 course.disabled=excel.disabled=busy||!state;
 pub.disabled=busy||!pending||(pending.removed.length>0&&!$('confirm').checked);
 for(const b of document.querySelectorAll('#history button,#editors button'))b.disabled=busy;
}
function clear(){pending=null;excel.value='';$('preview').hidden=true;serial++;enable();}
function sample(){
 const rows=pending?.schedule.groups[$('sampleGroup').value]??[];
 const table=node('table'),head=node('tr');
 for(const s of ['День','Время','Занятие','Аудитория'])head.append(node('th',s));
 table.append(head);
 for(const [day,time,kind,subject,teacher,room] of rows){
  const row=node('tr');for(const v of [day,time,[kind,subject,teacher].filter(Boolean).join(' · '),room||'—'])row.append(node('td',v));
  table.append(row);
 }
 $('sample').replaceChildren(table);
}
function showHistory(){
 const count=state.data[course.value].version;
 $('history').replaceChildren(...state.data[course.value].history.map(v=>{
  const li=node('li',v.version===0?'Исходное расписание':'Версия '+v.version+' · '+v.updated_at.replace('T',' ').replace('Z',' UTC'));
  if(v.version<count){const b=node('button','Восстановить');b.className='secondary';b.onclick=()=>run(async()=>{
   const c=Number(course.value);
   if(!window.confirm('Восстановить эту версию только для курса '+c+'?'))return;
   await request('rollback',{course:c,expected:count,version:v.version});
   clear();await reload();note('Предыдущая версия восстановлена.');
  });li.append(b);}else li.append(' · опубликовано');
  return li;
 }));
}
async function issueInvite(email){
 const result=await request('invite',email?{email}:{});
 $('inviteLink').value=new URL(result.path,location.origin).href;
 $('inviteBox').hidden=false;
 note('Ссылка действительна сутки. Передайте её только этому человеку.');
}
$('copyInvite').onclick=()=>run(async()=>{await navigator.clipboard.writeText($('inviteLink').value);note('Ссылка скопирована.');});
$('ownerInvite').onclick=()=>run(()=>issueInvite());
$('signOut').onclick=()=>run(async()=>{
 const r=await fetch('/api/session/logout',{method:'POST',headers:{'Content-Type':'application/json','X-Schedule-Admin':'1'},body:'{}'});
 if(!r.ok)throw new Error('Не удалось выйти.');
 location.replace('/admin');
});
async function reload(){
 state=await request('state');$('editors').hidden=state.role!=='owner';showHistory();
 $('editorList').replaceChildren(...(state.editors??[]).map(x=>{
  const li=node('li',x.email),b=node('button','Убрать');
  const inviteButton=node('button','Создать ссылку');inviteButton.className='secondary';inviteButton.onclick=()=>run(()=>issueInvite(x.email));b.className='secondary';b.onclick=()=>run(async()=>{
   if(!window.confirm('Убрать доступ у этого аккаунта?'))return;
   await request('editors',{action:'remove',email:x.email});await reload();note('Доступ убран.');
  });li.append(inviteButton,b);return li;
 }));enable();
}
course.onchange=()=>{clear();showHistory();note('')};
$('sampleGroup').onchange=sample;
$('confirm').onchange=enable;
excel.onchange=()=>run(async()=>{
 const file=excel.files[0];if(!file)return;
 const c=Number(course.value), ticket=++serial;
 pending=null;$('preview').hidden=true;
 if(!/\.xlsx$/i.test(file.name)||file.size>4_000_000)throw new Error('Нужен файл .xlsx до 4 МБ.');
 note('Проверяю Excel…');
 const {groups,special,excluded,sheet}=await parseSchedule(await file.arrayBuffer(),c);
 if(ticket!==serial)return;
 const keys=Object.keys(groups), before=state.data[c].groups, added=keys.filter(g=>!before.includes(g)), removed=before.filter(g=>!keys.includes(g));
 pending={course:c,expected:state.data[c].version,schedule:{groups,special},removed};
 $('overview').textContent='Курс '+c+' · лист «'+sheet+'» · групп: '+keys.length+' · занятий: '+Object.values(groups).reduce((n,x)=>n+x.length,0)+' · пропущено КМРО: '+excluded;
 $('diff').textContent=[added.length?'Новые группы: '+added.join(', '):'',removed.length?'Нет в файле: '+removed.join(', '):''].filter(Boolean).join('. ')||'Список групп не изменился.';
 $('confirm').checked=false;$('confirmRow').hidden=removed.length===0;
 $('sampleGroup').replaceChildren(...keys.map(k=>new Option(k,k)));
 $('preview').hidden=false;sample();note('Файл проверен. Пока ничего не опубликовано.');
});
pub.onclick=()=>run(async()=>{
 if(!pending||pending.removed.length&&!$('confirm').checked)return;
 if(!window.confirm('Опубликовать расписание курса '+pending.course+' для всех студентов?'))return;
 await request('publish',{...pending,confirmRemoval:$('confirm').checked});clear();await reload();note('Расписание опубликовано.');
});
$('editorForm').onsubmit=e=>{e.preventDefault();void run(async()=>{
 const email=$('email').value;await request('editors',{action:'add',email});$('email').value='';await reload();await issueInvite(email);
})};
void run(async()=>{await reload();note('Выберите курс и файл Excel.')});
