/* Hosted-only identity provided by Sites' dispatch after sign-in. */
const DAYS=['Душанбе','Сешанбе','Чоршанбе','Панҷшанбе','Ҷумъа','Шанбе'];
const groupPattern=/^[\p{L}\d][\p{L}\d ._\-–]{1,47}$/u;
const emailPattern=/^[^\s@]{1,100}@[^\s@.]+(?:\.[^\s@.]+)+$/;
const badChars=/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;
function validText(x,max){return typeof x==='string'&&x.length<=max&&!badChars.test(x);}
function kmro(x){return /^КМРО(?:\b|\s|$)/u.test(x.normalize('NFKC').toUpperCase().trim());}
const asMinute=x=>{const [h,m]=x.split(':').map(Number);return h*60+m};
export function validateCourse(x){
 if(!x||Array.isArray(x)||typeof x.groups!=='object'||x.groups===null||Array.isArray(x.groups))throw new Error('Не найдено расписание групп.');
 if(!x.special||typeof x.special!=='object'||Array.isArray(x.special)||
 Object.entries(x.special).some(([k,v])=>!DAYS.includes(k)||!validText(v,100)))throw new Error('В файле есть неподдерживаемые примечания.');
 const entries=Object.entries(x.groups);
 if(entries.length<1||entries.length>80)throw new Error('Проверьте список групп.');
 let total=0;
 for(const [g,rs] of entries){
  if(!groupPattern.test(g)||!/[0-9]/.test(g)||!Array.isArray(rs)||rs.length<1||rs.length>180)throw new Error('В группе нет читаемого расписания.');
  for(const row of rs){
   if(!Array.isArray(row)||row.length!==6||!DAYS.includes(row[0])||
    typeof row[1]!=='string'||!/^(?:[01]\d|2[0-3]):[0-5]\d–(?:[01]\d|2[0-3]):[0-5]\d$/.test(row[1])||
    !row.slice(2).every((v,i)=>validText(v,[110,220,120,48][i]))||!/[\p{L}]/u.test(row[3])||kmro(row[2])||kmro(row[3]))throw new Error('Найдена недопустимая запись о занятии.');
   const [a,b]=row[1].split('–').map(asMinute);if(a>=b)throw new Error('Время окончания должно быть позже начала.');
   if(++total>5000)throw new Error('Слишком много записей для одного курса.');
  }
 }
 return {groups:x.groups,special:x.special};
}
function reply(value,status=200,type='application/json; charset=utf-8',extra={}){
 return new Response(type.startsWith('application/json')?JSON.stringify(value):value,{status,headers:{
 'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
 'Referrer-Policy':'same-origin',...extra}});
}
const json=(v,status)=>reply(v,status);
async function readBody(req,max=700000){
 if(!req.headers.get('content-type')?.match(/^application\/json(?:\s*;|$)/i))throw new Error('Требуется JSON.');
 const reader=req.body?.getReader();if(!reader)throw new Error('Нет данных.');
 const decoder=new TextDecoder('utf-8',{fatal:true});let n=0,s='';
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;
   if(n>max){await reader.cancel();throw new Error('Превышен размер загрузки.');}
   s+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(s+decoder.decode());
 }finally{reader.releaseLock();}
}
const currentSql='SELECT version,payload,updated_at FROM schedule_revisions WHERE course=? ORDER BY version DESC LIMIT 1';
const safeJson=o=>JSON.stringify(o).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
function sameOrigin(req,url){return req.headers.get('origin')===url.origin && req.headers.get('x-schedule-admin')==='1';}
export function buildWorker(assets){return {
 async fetch(req,env){
  const url=new URL(req.url),p=url.pathname,m=req.method;
  const current=async course=>env.DB.prepare(currentSql).bind(course).first();
  try{
   if(m==='GET'&&p==='/')return reply(assets.html,200,'text/html; charset=utf-8');
   if(m==='GET'&&p==='/app.js')return reply(assets.js,200,'text/javascript; charset=utf-8');
   if(m==='GET'&&p==='/data.js'){
    const data={...assets.seed};
    try{
     if(env.DB){
      const rs=await env.DB.prepare('SELECT a.course,a.payload FROM schedule_revisions a JOIN (SELECT course,max(version) version FROM schedule_revisions GROUP BY course) b ON a.course=b.course AND a.version=b.version').all();
      for(const row of rs.results??[])data[row.course]=JSON.parse(row.payload);
     }
    }catch{ return reply('window.schedule='+safeJson(assets.seed)+';',200,'text/javascript; charset=utf-8'); }
    return reply('window.schedule='+safeJson(data)+';',200,'text/javascript; charset=utf-8');
   }
   const loginCsp={'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
   if(m==='GET'&&p==='/admin-login.js')return reply(assets.loginJS,200,'text/javascript; charset=utf-8');
   if(!env.DB&&(p.startsWith('/api/')||p.startsWith('/admin')))return json({error:'Хранилище расписания не подключено.'},503);
   if(p.startsWith('/api/session/')){
    if(m!=='POST'||!sameOrigin(req,url))return json({error:'Откройте админку на этом сайте.'},403);
    let b;try{b=await readBody(req,5000);}catch{return json({error:'Не удалось прочитать запрос.'},400);}
    return await replySession(req,env,p.slice('/api/session/'.length),b,(data,status,opts)=>reply(data,status,'application/json; charset=utf-8',opts?.cookie?{'Set-Cookie':opts.cookie}:{}));
   }
   if(p==='/admin/owner-setup'&&m==='GET'){
    if(req.headers.get('oai-authenticated-user-id')&&normalize(req.headers.get('oai-authenticated-user-email'))===ownerEmail(env)&&ownerEmail(env))
     return reply(assets.ownerHtml,200,'text/html; charset=utf-8',loginCsp);
    return reply('<!doctype html><meta charset="utf-8"><title>Настройка владельца</title><p><a href="/signin-with-chatgpt?return_to=%2Fadmin%2Fowner-setup" target="_top">Подтвердить владельца один раз</a></p><p><a href="/admin">Обычный вход</a></p>',200,'text/html; charset=utf-8',loginCsp);
   }
   if(!p.startsWith('/api/admin/')&&p!=='/admin'&&p!=='/admin.js')return json({error:'Страница не найдена.'},404);
   const {role}=await principal(req,env);
   if(p==='/admin'&&m==='GET'&&!['owner','editor'].includes(role))return reply(assets.loginHtml,200,'text/html; charset=utf-8',loginCsp);
   if(!['owner','editor'].includes(role))return json({error:role==='anonymous'?'Войдите в аккаунт.':'У этого аккаунта нет доступа к админке.'},role==='anonymous'?401:403);
   if(p==='/admin'&&m==='GET')return reply(assets.adminHtml,200,'text/html; charset=utf-8',{'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"});
   if(p==='/admin.js'&&m==='GET')return reply(assets.adminJS,200,'text/javascript; charset=utf-8');
   if(p==='/api/admin/state'&&m==='GET'){
    const data={};
    for(let i=1;i<=4;i++){
     const x=await current(i);
     const hs=await env.DB.prepare('SELECT version,updated_at FROM schedule_revisions WHERE course=? ORDER BY version DESC LIMIT 25').bind(i).all();
     data[i]={version:x?.version??0,groups:Object.keys(x?JSON.parse(x.payload).groups:assets.seed[i].groups),history:[...(hs.results??[]),{version:0,updated_at:null}]};
    }
    const editors=role==='owner'?(await env.DB.prepare('SELECT email FROM schedule_editors ORDER BY email').all()).results:[];
    return json({role,data,editors});
   }
   if(m!=='POST')return json({error:'Операция недоступна.'},405);
   if(!sameOrigin(req,url))return json({error:'Откройте админку на этом сайте.'},403);
   let b;try{b=await readBody(req);}catch(e){return json({error:e.message},400);}
   if(p==='/api/admin/editors'){
    if(role!=='owner')return json({error:'Доступ выдаёт только владелец.'},403);
    const email=typeof b?.email==='string'?b.email.trim().toLowerCase():'';
    if(!emailPattern.test(email)||email.length>200||!['add','remove'].includes(b?.action))return json({error:'Проверьте адрес аккаунта и действие.'},400);
    if(b.action==='add')await env.DB.prepare('INSERT OR IGNORE INTO schedule_editors(email) VALUES (?)').bind(email).run();
    else await env.DB.batch([
      env.DB.prepare('DELETE FROM schedule_editors WHERE email=?').bind(email),
      env.DB.prepare('DELETE FROM schedule_login WHERE email=? AND email<>?').bind(email,ownerEmail(env)),
      env.DB.prepare('DELETE FROM schedule_sessions WHERE email=? AND email<>?').bind(email,ownerEmail(env)),
    ]);
    return json({ok:true});
   }
   if(p==='/api/admin/invite'){
    if(role!=='owner')return json({error:'Ссылки создаёт только владелец.'},403);
    const path=await invite(env,normalize(b?.email)||ownerEmail(env));
    return path?json({path}):json({error:'Сначала добавьте рабочий адрес редактора.'},400);
   }
   if(!['/api/admin/publish','/api/admin/rollback'].includes(p))return json({error:'Операция недоступна.'},404);
   const c=b?.course,v=b?.expected;
   if(!Number.isSafeInteger(c)||c<1||c>4||!Number.isSafeInteger(v)||v<0)return json({error:'Проверьте курс и версию.'},400);
   let item;
   if(p.endsWith('/rollback')){
    if(!Number.isSafeInteger(b.version)||b.version<0||b.version>=v)return json({error:'Выберите предыдущую версию.'},400);
    const old=b.version===0?{payload:JSON.stringify(assets.seed[c])}:await env.DB.prepare('SELECT payload FROM schedule_revisions WHERE course=? AND version=?').bind(c,b.version).first();
    if(!old)return json({error:'Версия не найдена.'},404);
    item=old.payload;
   }else{
    try{item=JSON.stringify(validateCourse(b.schedule));}catch(e){return json({error:e.message},400);}
    const live=await current(c);
    const before=Object.keys(live?JSON.parse(live.payload).groups:assets.seed[c].groups);
    const after=new Set(Object.keys(b.schedule.groups));
    if(before.some(g=>!after.has(g))&&b.confirmRemoval!==true)return json({error:'Подтвердите, что отсутствующие в Excel группы нужно убрать.'},400);
   }
   const dbResult=await env.DB.prepare('INSERT OR IGNORE INTO schedule_revisions(course,version,payload) SELECT ?,?,? WHERE ? = COALESCE((SELECT MAX(version) FROM schedule_revisions WHERE course=?),0)').bind(c,v+1,item,v,c).run();
   return dbResult.meta.changes===1?json({ok:true,version:v+1}):json({error:'Расписание изменилось. Обновите страницу и повторите.'},409);
  }catch{return json({error:'Сервис временно недоступен.'},503);}
 }
};}
