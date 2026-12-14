const DAYS=['Душанбе','Сешанбе','Чоршанбе','Панҷшанбе','Ҷумъа','Шанбе'];
const dec=new TextDecoder('utf-8',{fatal:true});
const MAX_BYTES=4_000_000;
const MAX_XML=3_000_000;
const NS_REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const get=(doc,name)=>[...doc.getElementsByTagNameNS('*',name)];
const clean=v=>String(v??'').replace(/[\s\u00a0]+/g,' ').trim();
const groupRE=/^(?:\d+[-BВ])\d/;
const isLesson=x=>x.length>9&&x.includes('/');
const isRoom=x=>/^(?:\d{1,4}(?:\.\d+)?[А-Яа-яA-Za-z]?|КЭ(?:\s*\d+)?|Т\/?[ВЗ])$/i.test(x)&&x!=='0';
function entries(input){
 const bytes=new Uint8Array(input), v=new DataView(input);
 if(bytes.length>MAX_BYTES||bytes.length<22)throw new Error('Нужен файл .xlsx не больше 4 МБ.');
 let end=-1;
 for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(v.getUint32(i,true)===0x06054b50&&i+22+v.getUint16(i+20,true)===bytes.length){end=i;break;}
 if(end<0)throw new Error('Не удалось открыть файл Excel.');
 const count=v.getUint16(end+10,true), idx=new Map();
 if(v.getUint16(end+4,true)||v.getUint16(end+6,true)||count>1500)throw new Error('Неподдерживаемый архив Excel.');
 let p=v.getUint32(end+16,true);
 for(let j=0;j<count;j++){
  if(p+46>end||v.getUint32(p,true)!==0x02014b50)throw new Error('Повреждён файл Excel.');
  const len=v.getUint16(p+28,true), next=p+46+len+v.getUint16(p+30,true)+v.getUint16(p+32,true);
  if(next>end)throw new Error('Повреждён каталог Excel.');
  const key=dec.decode(bytes.subarray(p+46,p+46+len));
  if(idx.has(key))throw new Error('В Excel повторяется часть архива.');
  idx.set(key,{start:v.getUint32(p+42,true),compressed:v.getUint32(p+20,true),length:v.getUint32(p+24,true),method:v.getUint16(p+10,true),flags:v.getUint16(p+8,true)});
  p=next;
 }
 return async key=>{
  const x=idx.get(key);if(!x)return '';
  const i=x.start;
  if(x.length>MAX_XML||i+30>end||x.flags&1||v.getUint32(i,true)!==0x04034b50)throw new Error('Этот файл Excel слишком большой или защищён.');
  const start=i+30+v.getUint16(i+26,true)+v.getUint16(i+28,true);
  if(start+x.compressed>end)throw new Error('Повреждены данные Excel.');
  const data=bytes.subarray(start,start+x.compressed);
  if(x.method===0){if(data.length!==x.length)throw new Error('Повреждены данные Excel.');return dec.decode(data);}
  if(x.method!==8)throw new Error('Формат сжатия Excel не поддерживается.');
  const reader=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});let s='',nr=0;
  for(;;){const {done,value}=await reader.read();if(done)break;nr+=value.byteLength;if(nr>MAX_XML||nr>x.length){await reader.cancel();throw new Error('Данные Excel превышают допустимый размер.');}s+=decoder.decode(value,{stream:true});}
  if(nr!==x.length)throw new Error('Данные Excel повреждены.');
  return s+decoder.decode();
 };
}
function doc(text){
 if(!text||/<!DOCTYPE/i.test(text))throw new Error('В файле нет нужного листа.');
 const d=new DOMParser().parseFromString(text,'application/xml');
 if(get(d,'parsererror').length)throw new Error('Книга Excel повреждена.');
 return d;
}
function rc(key){
 const m=/^([A-Z]{1,3})([1-9]\d{0,5})$/.exec(key??'');if(!m)return null;
 let n=0;for(const ch of m[1])n=n*26+ch.charCodeAt(0)-64;return [Number(m[2]),n];
}
export async function parseSchedule(buffer,course){
 const read=entries(buffer),book=doc(await read('xl/workbook.xml'));
 const first=get(book,'sheet')[0];if(!first)throw new Error('Файл не содержит листов.');
 const name=first.getAttribute('name')??'';
 const match=/курс(?:и)?\s*(\d+)/i.exec(name);
 if(match&&Number(match[1])!==course)throw new Error('Курс в названии листа не совпадает с выбранным.');
 const relid=first.getAttributeNS(NS_REL,'id')??first.getAttribute('r:id');
 const rel=doc(await read('xl/_rels/workbook.xml.rels'));
 const target=get(rel,'Relationship').find(x=>x.getAttribute('Id')===relid)?.getAttribute('Target')??'';
 const sheetPath=target.startsWith('/')?target.slice(1):'xl/'+target;
 if(!/^xl\/worksheets\/[\w-]+\.xml$/.test(sheetPath))throw new Error('Не удалось найти таблицу расписания.');
 const str=await read('xl/sharedStrings.xml');
 const shared=str?get(doc(str),'si').map(x=>get(x,'t').map(t=>t.textContent).join('')):[];
 const sheet=doc(await read(sheetPath)),grid=new Map(),merge=new Map();const key=(r,c)=>r*1000+c;
 let maxRow=0,maxCol=0;
 for(const x of get(sheet,'c')){
  const at=rc(x.getAttribute('r'));if(!at)continue;
  const [r,c]=at;if(r>300||c>120)continue;
  const t=x.getAttribute('t'),v=get(x,'v')[0]?.textContent??'';
  const val=t==='s'?shared[Number(v)]??'':t==='inlineStr'?get(x,'t').map(z=>z.textContent).join(''):v;
  if(val){grid.set(key(r,c),val);maxRow=Math.max(maxRow,r);maxCol=Math.max(maxCol,c);}
 }
 const raw=(r,c)=>grid.get(key(r,c))??'';
 for(const x of get(sheet,'mergeCell')){
  const [a,b]=(x.getAttribute('ref')??'').split(':').map(rc);if(!a||!b||b[0]>300||b[1]>120)continue;
  for(let r=a[0];r<=b[0];r++)for(let c=a[1];c<=b[1];c++)merge.set(key(r,c),[a,b]);
 }
 const header=Array.from({length:12},(_,i)=>i+1).find(r=>Array.from({length:maxCol},(_,i)=>clean(raw(r,i+1))).filter(v=>groupRE.test(v)).length>1);
 if(!header)throw new Error('Не найден заголовок с группами. Используйте тот же шаблон Excel.');
 for(let r=1;r<header;r++)for(let c=1;c<=maxCol;c++){
  const explicit=/^КУРСИ\s+(\d)\s*$/i.exec(clean(raw(r,c)));
  if(explicit&&Number(explicit[1])!==course)throw new Error('Выбран не тот курс.');
 }
 const starts=[];for(let c=4;c<=maxCol;c++){const g=clean(raw(header,c));if(groupRE.test(g))starts.push([c,g]);}
 const last=starts.at(-1)[0], end=merge.get(key(header,last))?.[1]?.[1]??last+1;
 const slots=starts.map(([c,g],i)=>[c,i+1<starts.length?starts[i+1][0]-1:end,g]);
 const groups=Object.fromEntries(starts.map(([,g])=>[g,[]])),special={};
 let day=null,time=null,excluded=0;
 for(let r=header+1;r<=maxRow;r++){
  const d=clean(raw(r,1));if(DAYS.includes(d)){day=d;time=null;}
  const t=raw(r,3).match(/\d{1,2}:\d\d/g);if(t?.length===2)time=t.map(x=>x.padStart(5,'0')).join('–');
  const label=clean(raw(r,2));if(day&&label.toUpperCase().includes('ҲАРБ')){special[day]=label;time=null;}
  if(!day||!time)continue;
  for(let c=4;c<=end;c++){
   const val=clean(raw(r,c));if(!isLesson(val))continue;
   const right=merge.get(key(r,c))?.[1]?.[1]??c;
   const match=slots.filter(([a,b])=>a<=right&&b>=c);if(!match.length)continue;
   let room='';
   for(let j=right+1;j<=Math.min(end,Math.max(...match.map(p=>p[1])));j++){
    const at=merge.get(key(r,j))?.[0];const cell=clean(at?raw(...at):raw(r,j));
    if(isRoom(cell)){room=cell.replace(/\.0$/,'');break;}if(isLesson(cell))break;
   }
   let [kind='',subject='',teacher='']=val.split('/').map(clean);
   if(!subject){subject=kind;kind='';}
   if(!/[\p{L}]/u.test(subject))continue;
   if(/^КМРО(?:\s|$)/i.test(kind)||/^КМРО(?:\s|$)/i.test(subject)){excluded+=match.length;continue;}
   for(const [,,g] of match){
    const row=[day,time,kind,subject,teacher,room];
    if(!groups[g].some(x=>x.every((v,i)=>v===row[i])))groups[g].push(row);
   }
  }
 }
 if(Object.values(groups).some(x=>!x.length))throw new Error('У одной или нескольких групп нет читаемых занятий. Проверьте, что загружен полный лист курса.');
 return {groups,special,excluded,sheet:name};
}
