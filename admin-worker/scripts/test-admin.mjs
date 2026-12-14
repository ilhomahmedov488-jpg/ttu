import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {parseSchedule} from '../admin/xlsx.mjs';
import {validateCourse} from '../admin/worker.mjs';
import worker from '../dist/server/index.js';
const seed=JSON.parse((await readFile(new URL('../web/data.js',import.meta.url),'utf8')).trim().replace(/^window\.schedule=/,'').replace(/;$/,''));
// Browser XML adapter for the integration test. Parse with the system XML
// implementation, then expose only the DOM methods used by the importer.
const python=`import sys,json,xml.etree.ElementTree as E
def convert(e): return [e.tag.split('}')[-1],e.attrib,''.join(e.itertext()),[convert(x) for x in e]]
print(json.dumps(convert(E.fromstring(sys.stdin.read())),ensure_ascii=False))`;
function element([tag,at,text,children]){
 const kids=children.map(element);
 return {tag,textContent:text,getAttribute:k=>at[k]??null,getAttributeNS:(n,k)=>at['{'+n+'}'+k]??null,
  getElementsByTagNameNS:(_,name)=>kids.flatMap(k=>[...(k.tag===name?[k]:[]),...k.getElementsByTagNameNS('*',name)])};
}
globalThis.DOMParser=class{parseFromString(xml){
 const r=spawnSync('python',['-c',python],{input:xml,encoding:'utf8',maxBuffer:12_000_000});
 if(r.status!==0)throw Error(r.stderr);
 const root=element(JSON.parse(r.stdout));return {getElementsByTagNameNS:(_,name)=>[...(root.tag===name?[root]:[]),...root.getElementsByTagNameNS('*',name)]};
}};
for(let c=1;c<=4;c++){
 const data=await readFile(new URL('../../курси '+c+'.xlsx',import.meta.url));
 const item=await parseSchedule(new Uint8Array(data).buffer,c);
 const clean=validateCourse(item);
 assert.deepEqual(Object.keys(clean.groups),Object.keys(seed[c].groups));
 const size=x=>Object.values(x.groups).reduce((n,r)=>n+r.length,0);
 const validOld={groups:Object.fromEntries(Object.entries(seed[c].groups).map(([g,rows])=>[g,rows.filter(r=>/[\p{L}]/u.test(r[3]))]))};
 assert.equal(size(clean),size(validOld),'different amount in course '+c);
 console.log('Workbook',c,Object.keys(clean.groups).length,size(clean),'classes');
}
const raw=new DatabaseSync(':memory:');
for(const name of ['0001_schedule.sql','0002_editor_login.sql'])raw.exec(await readFile(new URL('../drizzle/'+name,import.meta.url),'utf8'));
const env={SCHEDULE_OWNER_EMAIL:'owner@example.invalid',DB:{prepare:sql=>({bind:(...args)=>({
 first:async()=>raw.prepare(sql).get(...args)??null,
 all:async()=>({results:raw.prepare(sql).all(...args)}),
 run:async()=>({meta:raw.prepare(sql).run(...args)})
}),all:async()=>({results:raw.prepare(sql).all()})}),batch:async (items)=>Promise.all(items.map(x=>x.run()))}};
const send=(path,{email,session,body,origin='https://test.invalid'}={})=>worker.fetch(new Request('https://test.invalid'+path,{
 method:body?'POST':'GET',headers:{...(email?{'oai-authenticated-user-id':'synthetic','oai-authenticated-user-email':email}:{}),
 ...(session?{'Cookie':session}:{}),...(body?{'Origin':origin,'Content-Type':'application/json','X-Schedule-Admin':'1'}:{})},...(body?{body:JSON.stringify(body)}:{})}),env);
const owner='owner@example.invalid', deputy='deputy@example.invalid';
assert.match(await (await send('/admin')).text(),/Код доступа/);
assert.doesNotMatch(await (await send('/admin')).text(),/signin-with-chatgpt/);
assert.equal((await send('/api/admin/state')).status,401);
assert.equal((await send('/api/admin/state',{email:deputy})).status,401);
assert.equal((await send('/api/session/bootstrap',{email:deputy,body:{}})).status,403);
const sessionCookie=r=>r.headers.get('set-cookie').split(';')[0];
const boot=await send('/api/session/bootstrap',{email:owner,body:{}});
assert.equal(boot.status,200);assert.match(boot.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Strict/);
const os=sessionCookie(boot);
assert.equal((await send('/api/admin/editors',{session:os,body:{email:deputy,action:'add'},origin:'https://other.invalid'})).status,403);
assert.equal((await send('/api/admin/editors',{session:os,body:{email:deputy,action:'add'}})).status,200);
const makeInvite=async()=>new URL((await (await send('/api/admin/invite',{session:os,body:{email:deputy}})).json()).path,'https://test.invalid').hash.split('=')[1];
const older=await makeInvite(), latest=await makeInvite();
assert.equal((await send('/api/session/claim',{body:{invitation:older}})).status,400);
assert.equal((await send('/api/session/claim',{body:{invitation:latest},origin:'https://other.invalid'})).status,403);
const claim=await send('/api/session/claim',{body:{invitation:latest}});
assert.equal(claim.status,200);
const {code}=await claim.json(), ds=sessionCookie(claim);
assert.equal((await send('/api/session/claim',{body:{invitation:latest}})).status,400);
assert.equal((await send('/api/admin/state',{session:ds})).status,200);
assert.equal((await send('/api/admin/editors',{session:ds,body:{email:owner,action:'remove'}})).status,403);
const re=await send('/api/session/login',{body:{email:deputy,code}});
assert.equal(re.status,200);
const rs=sessionCookie(re);
assert.equal((await send('/api/session/logout',{session:rs,body:{}})).status,200);
assert.equal((await send('/api/admin/state',{session:rs})).status,401);
const sample=structuredClone(seed[4]);Object.values(sample.groups)[0][0][3]='Синтетическая новая пара';
const bad=structuredClone(sample);Object.values(bad.groups)[0][0][2]='КМРО';
assert.equal((await send('/api/admin/publish',{session:ds,body:{course:4,expected:0,schedule:bad}})).status,400);
assert.equal((await send('/api/admin/publish',{session:ds,body:{course:4,expected:0,schedule:sample}})).status,200);
assert.equal((await send('/api/admin/publish',{session:ds,body:{course:4,expected:0,schedule:sample}})).status,409);
const readData=async()=>JSON.parse((await (await send('/data.js')).text()).replace(/^window\.schedule=/,'').replace(/;$/,''));
assert.deepEqual((await readData())[1],seed[1]);
assert.deepEqual((await readData())[4],sample);
assert.equal((await send('/api/admin/rollback',{session:ds,body:{course:4,expected:1,version:0}})).status,200);
assert.deepEqual((await readData())[4],seed[4]);
assert.equal((await send('/api/admin/editors',{session:os,body:{email:deputy,action:'remove'}})).status,200);
assert.equal((await send('/api/admin/state',{session:ds})).status,401);
assert.equal((await send('/api/session/login',{body:{email:deputy,code}})).status,403);
console.log('Verified owner/editor permissions, write isolation, stale-version checks and rollback.');
