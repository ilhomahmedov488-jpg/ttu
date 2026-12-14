const SESSION_NAME='__Host-ttu-editor';
const TTL=14*24*3600;
const CODE=/^[0-9a-f]{64}$/;
const EMAIL=/^[^\s@]{1,100}@[^\s@.]+(?:\.[^\s@.]+)+$/;
const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
const token=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const digest=async value=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))));
const epoch=()=>Math.floor(Date.now()/1000);
const normalize=(s)=>typeof s==='string'?s.trim().toLowerCase():'';
const ownerEmail=env=>normalize(env.SCHEDULE_OWNER_EMAIL);
const validEmail=s=>s.length<=200&&EMAIL.test(s);
function cookie(value,age){return SESSION_NAME+'='+value+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Strict';}
function requestToken(req){
 const values=(req.headers.get('cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(SESSION_NAME+'='));
 const raw=values.length===1?values[0].slice(SESSION_NAME.length+1):'';
 return CODE.test(raw)?raw:null;
}
async function roleFor(env,email){
 if(!email)return 'anonymous';
 if(email===ownerEmail(env))return 'owner';
 return await env.DB.prepare('SELECT 1 FROM schedule_editors WHERE email=?').bind(email).first()?'editor':'denied';
}
async function principal(req,env){
 const raw=requestToken(req);if(!raw)return {role:'anonymous'};
 const s=await env.DB.prepare('SELECT s.email FROM schedule_sessions s JOIN schedule_login l ON l.email=s.email AND l.generation=s.generation WHERE s.token_hash=? AND s.expiry>?').bind(await digest(raw),epoch()).first();
 return s?{email:s.email,role:await roleFor(env,s.email)}:{role:'anonymous'};
}
async function newSession(env,email,generation){
 const sid=token(),now=epoch();
 await env.DB.prepare('DELETE FROM schedule_sessions WHERE expiry<=?').bind(now).run();
 await env.DB.prepare('INSERT INTO schedule_sessions(token_hash,email,generation,expiry) VALUES(?,?,?,?)').bind(await digest(sid),email,generation,now+TTL).run();
 return cookie(sid,TTL);
}
async function invite(env,email){
 const role=await roleFor(env,email);
 if(!validEmail(email)||!['owner','editor'].includes(role))return null;
 const raw=token();
 await env.DB.prepare('INSERT INTO schedule_login(email,invitation_hash,invitation_until) VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET invitation_hash=excluded.invitation_hash,invitation_until=excluded.invitation_until').bind(email,await digest(raw),epoch()+86400).run();
 return '/admin#activate='+raw;
}
async function replySession(req,env,mode,b,respond){
 if(mode==='logout'){
  const sid=requestToken(req);if(sid)await env.DB.prepare('DELETE FROM schedule_sessions WHERE token_hash=?').bind(await digest(sid)).run();
  return respond({ok:true},200,{cookie:cookie('',0)});
 }
 if(mode==='bootstrap'){
  // The existing, verified Site owner can migrate their own login. Deputy
  // accounts never use the platform identity or this endpoint.
  const id=req.headers.get('oai-authenticated-user-id'),email=normalize(req.headers.get('oai-authenticated-user-email'));
  if(!id||!email||email!==ownerEmail(env))return respond({error:'Начальную настройку выполняет владелец сайта.'},403);
  await env.DB.prepare('INSERT OR IGNORE INTO schedule_login(email) VALUES(?)').bind(email).run();
  const x=await env.DB.prepare('SELECT generation FROM schedule_login WHERE email=?').bind(email).first();
  return respond({ok:true},200,{cookie:await newSession(env,email,x.generation)});
 }
 if(mode==='claim'){
  const invitation=b?.invitation;
  if(typeof invitation!=='string'||!CODE.test(invitation))return respond({error:'Ссылка недействительна или уже использована.'},400);
  const code=token();
  const record=await env.DB.prepare('UPDATE schedule_login SET invitation_hash=NULL,invitation_until=NULL,access_hash=?,generation=generation+1 WHERE invitation_hash=? AND invitation_until>? AND (email=? OR EXISTS(SELECT 1 FROM schedule_editors e WHERE e.email=schedule_login.email)) RETURNING email,generation').bind(await digest(code),await digest(invitation),epoch(),ownerEmail(env)).first();
  if(!record)return respond({error:'Ссылка недействительна или уже использована.'},400);
  return respond({ok:true,email:record.email,code},200,{cookie:await newSession(env,record.email,record.generation)});
 }
 if(mode==='login'){
  const email=normalize(b?.email), code=normalize(b?.code);
  if(!validEmail(email)||!CODE.test(code))return respond({error:'Неверная почта или код доступа.'},400);
  const rec=await env.DB.prepare('SELECT generation FROM schedule_login WHERE email=? AND access_hash=?').bind(email,await digest(code)).first();
  if(!rec||!['owner','editor'].includes(await roleFor(env,email)))return respond({error:'Неверная почта или код доступа.'},403);
  return respond({ok:true},200,{cookie:await newSession(env,email,rec.generation)});
 }
 return respond({error:'Операция недоступна.'},404);
}
