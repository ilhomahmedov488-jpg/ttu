'use strict';
const days=['Душанбе','Сешанбе','Чоршанбе','Панҷшанбе','Ҷумъа','Шанбе','Якшанбе'];
const dayCodes=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const clock=new Intl.DateTimeFormat('en',{timeZone:'Asia/Dushanbe',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function nowLocal(now=new Date()){
 const p=Object.fromEntries(clock.formatToParts(now).map(({type,value})=>[type,value]));
 return [dayCodes.indexOf(p.weekday),Number(p.hour)*60+Number(p.minute)];
}
const mins=str=>{const [h,m]=str.split(':').map(Number);return 60*h+m};
const ends=row=>row[1].split('–').map(mins);
function findStatus(rows,day,minute){
 const today=rows.filter(r=>r[0]===days[day]);
 const current=today.filter(r=>{const [a,b]=ends(r);return a<=minute&&minute<b});
 if(current.length)return {type:'now',day,rows:current};
 for(let delta=0;delta<=7;delta++){
  const d=(day+delta)%7;
  if(delta===7&&d!==day)continue;
  const candidates=rows.filter(r=>r[0]===days[d]&&(delta>0||ends(r)[0]>minute));
  if(!candidates.length)continue;
  const start=Math.min(...candidates.map(r=>ends(r)[0]));
  return {type:'next',day:d,delta,rows:candidates.filter(r=>ends(r)[0]===start)};
 }
 return {type:'empty',rows:[]};
}
const el=id=>document.getElementById(id);
const data=window.schedule, course=el('course'), group=el('group'), query=el('query');
const create=(tag,text,css)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(css)n.className=css;return n};
const storage='jadvali-selection-v2';
function load(){try{const v=JSON.parse(localStorage.getItem(storage));return valid(v)?v:null}catch{return null}}
function valid(v){return v&&typeof v.group==='string'&&Object.hasOwn(data,v.course)&&Object.hasOwn(data[v.course].groups,v.group)}
function save(){try{localStorage.setItem(storage,JSON.stringify(choice))}catch{}}
let choice=load(), selected=nowLocal()[0], statusKey='';
function fill(oldGroup=''){
 const keys=Object.keys(data[course.value].groups);
 const prompt=new Option('Гурӯҳро интихоб кунед',''); prompt.disabled=true;
 group.replaceChildren(prompt,...keys.map(x=>new Option(x,x)));
 group.value=keys.includes(oldGroup)?oldGroup:'';
 el('save').disabled=!group.value;
}
function setup(){
 el('setup').hidden=false;el('schedule').hidden=true;el('cancel').hidden=!choice;
 if(choice)course.value=choice.course;
 fill(choice?.group);
}
function open(){
 el('setup').hidden=true;el('schedule').hidden=false;
 el('chosen').textContent='Курси '+choice.course+' · '+choice.group;
 statusKey='';query.value='';selected=nowLocal()[0];render();
}
function updateHero(state){
 const key=JSON.stringify(state);
 if(statusKey===key)return;
 statusKey=key;
 el('status').textContent=state.type==='now'?'Ҳоло дарс идома дорад':state.type==='next'?'Дарси навбатӣ'+(state.delta?' · '+days[state.day]:''):'Дарс ёфт нашуд';
 const pane=el('heroLessons');pane.replaceChildren();
 for(const [,time,kind,subject,teacher,room] of state.rows){
  const card=create('div','','slot');
  card.append(create('div',subject,'name'),create('div',room?'Ҳуҷра '+room:'Ҳуҷра нишон дода нашудааст','room'),create('p',time+' · '+[kind,teacher].filter(Boolean).join(' · '),'timing'));pane.append(card);
 }
 if(state.rows.length>1)pane.append(create('p','Дар ин вақт чанд сабт ҳаст.','extra'));
}
function render(){
 if(!choice||el('schedule').hidden)return;
 const [today,minute]=nowLocal(), bucket=data[choice.course], rows=bucket.groups[choice.group];
 const state=findStatus(rows,today,minute);
 updateHero(state);
 for(const b of el('days').children)b.setAttribute('aria-pressed',String(b.textContent===days[selected]));
 el('heading').textContent=days[selected];
 const out=el('result'), q=query.value.trim().toLocaleLowerCase();out.replaceChildren();
 const special=bucket.special[days[selected]];
 if(special&&!q)out.append(create('p',special,'notice'));
 const visible=rows.filter(r=>r[0]===days[selected]&&r.slice(2).join(' ').toLocaleLowerCase().includes(q)).sort((a,b)=>ends(a)[0]-ends(b)[0]);
 for(const r of visible){
  const [,time,kind,subject,teacher,room]=r;
  const row=create('article','',state.type==='now'&&state.rows.includes(r)?'row now':'row');
  const details=create('div');details.append(create('strong',subject),create('div',[kind,teacher].filter(Boolean).join(' · '),'meta'));
  row.append(create('time',time),details,create('span',room?'ауд. '+room:'ауд. —','au'));out.append(row);
 }
 if(!visible.length&&(!special||q))out.append(create('p',q?'Аз рӯи ҷустуҷӯ дарс ёфт нашуд.':'Дар ин рӯз дарс нест.','empty'));
}
for(const day of days.slice(0,6)){
 const b=create('button',day);b.type='button';b.onclick=()=>{selected=days.indexOf(day);render()};el('days').append(b);
}
course.onchange=()=>fill();
group.onchange=()=>{el('save').disabled=!group.value};
el('choose').onsubmit=e=>{e.preventDefault();const v={course:course.value,group:group.value};if(valid(v)){choice=v;save();open()}};
el('change').onclick=setup;el('cancel').onclick=open;
query.oninput=render;el('print').onclick=()=>window.print();
if(choice)open();else setup();
setInterval(render,15000);
