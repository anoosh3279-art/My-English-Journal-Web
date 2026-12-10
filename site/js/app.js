'use strict';
const $=(s,r=document)=>r.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const KEY='en_note_v1';
const PRESETS={openai:['https://api.openai.com/v1','gpt-4o-mini'],xai:['https://api.x.ai/v1','grok-3-mini'],openrouter:['https://openrouter.ai/api/v1','openai/gpt-4o-mini'],custom:['','']};
const DEF={settings:{aiBase:PRESETS.openai[0],aiModel:PRESETS.openai[1],aiKey:'',preset:'openai',font:'Caveat',size:26,night:false,useLT:true},entries:[],cards:{},info:{},sents:{},ignored:[],draft:''};
let S;
try{S=JSON.parse(localStorage.getItem(KEY)||'null')}catch{}
S=Object.assign({},DEF,S||{});S.settings=Object.assign({},DEF.settings,S.settings||{});
let saveT;function save(){clearTimeout(saveT);saveT=setTimeout(()=>{try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){toast('حافظه پر است')}},150)}
function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove('on'),2600)}
function modal(html){$('#mbody').innerHTML=html;$('#modal').hidden=false}
$('#mclose').onclick=()=>$('#modal').hidden=true;
function applyLook(){
 const r=document.documentElement.style,s=S.settings;
 r.setProperty('--hand',s.font+',cursive');r.setProperty('--hs',s.size+'px');
 document.body.classList.toggle('night',!!s.night);
}
// ---- image store (IndexedDB)
let idb;
function db(){return idb||(idb=new Promise((res,rej)=>{const r=indexedDB.open('en_pics',1);r.onupgradeneeded=()=>r.result.createObjectStore('p');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}))}
async function picGet(k){try{const d=await db();return await new Promise(res=>{const q=d.transaction('p').objectStore('p').get(k);q.onsuccess=()=>res(q.result);q.onerror=()=>res(null)})}catch{return null}}
async function picPut(k,v){try{const d=await db();d.transaction('p','readwrite').objectStore('p').put(v,k)}catch{}}
async function getPic(word){
 let p=await picGet(word);if(p)return p;
 try{p=await wordPicture(word)}catch{p=null}
 if(p)await picPut(word,p);return p;
}
// ---- navigation
let screen='write',last=null,tab='grammar';
function go(s){screen=s;document.querySelectorAll('#nav button').forEach(b=>b.classList.toggle('on',b.dataset.s===s));({write:vWrite,words:vWords,leitner:vLeitner,history:vHistory,settings:vSettings})[s]();$('#main').scrollTop=0}
document.querySelectorAll('#nav button').forEach(b=>b.onclick=()=>go(b.dataset.s));
window.goBack=()=>{if(!$('#modal').hidden){$('#modal').hidden=true;return true}if(screen!=='write'){go('write');return true}return false};
// ---- write
function vWrite(){
 $('#main').innerHTML=`<div class="page"><h2>✍️ بنویس…</h2><textarea id="txt" spellcheck="false" autocapitalize="sentences" placeholder="Write something in English here..." dir="ltr"></textarea></div>
 <div class="bar"><button class="btn" id="chk">🔍 بررسی کن</button><button class="btn alt" id="save">💾 ذخیره</button><button class="btn alt" id="clr">🧹 پاک</button></div><div id="out"></div>`;
 const t=$('#txt');t.value=S.draft||'';
 t.oninput=()=>{S.draft=t.value;save()};
 $('#clr').onclick=()=>{t.value='';S.draft='';save();$('#out').innerHTML='';last=null};
 $('#save').onclick=()=>{const x=t.value.trim();if(!x)return toast('متنی نیست');S.entries.unshift({id:Date.now(),text:x,ts:Date.now(),res:last&&last.text===x?last:null});save();toast('در تاریخچه ذخیره شد')};
 $('#chk').onclick=doCheck;
 if(last&&last.text===t.value)showRes();
}
async function doCheck(){
 const text=$('#txt').value.trim();if(!text)return toast('اول چیزی بنویس');
 const b=$('#chk');b.disabled=true;b.textContent='⏳ در حال بررسی…';
 const notes=[];let res=null;
 const known=new Set(S.ignored);
 try{
  if(aiConfigured(S.settings)){try{res=await checkAI(S.settings,text)}catch(e){notes.push('AI: '+e.message)}}
  if(!res&&S.settings.useLT){try{res=await checkLT(text)}catch(e){notes.push('LanguageTool در دسترس نبود.')}}
  if(!res)res=await checkOffline(text,known);
  else{res.vocab=res.vocab.filter(v=>!(v.kind==='spelling'&&known.has(v.wrong.toLowerCase())))}
 }catch(e){notes.push('خطا: '+e.message)}
 b.disabled=false;b.textContent='🔍 بررسی کن';
 if(!res){toast(notes.join(' ')||'خطا');return}
 res.text=text;res.notes=notes;last=res;tab='grammar';showRes();
}
function exHtml(l){return (l||[]).map(e=>`<div class="ex">${esc(e.en)}<small>${esc(e.fa)}</small></div>`).join('')}
function showRes(){
 const r=last,o=$('#out');if(!o||!r)return;
 const eng={ai:'هوش مصنوعی',lt:'LanguageTool',offline:'آفلاین'}[r.engine];
 const g=r.grammar,v=r.vocab;
 const tabs=`<div class="tabs"><button data-t="grammar" class="${tab==='grammar'?'on':''}">گرامر<b>${g.length}</b></button><button data-t="vocab" class="${tab==='vocab'?'on':''}">لغت و املا<b>${v.length}</b></button><button data-t="fixed" class="${tab==='fixed'?'on':''}">متن اصلاح‌شده</button></div>`;
 let body='';
 if(tab==='grammar')body=g.length?g.map((x,i)=>`<div class="card"><div class="wr"><s>${esc(x.wrong)}</s> → <u>${esc(x.right||'—')}</u></div>${x.ctx?`<div class="ctx">${esc(x.ctx)}</div>`:''}<div class="tt">${esc(x.title)}</div><div>${esc(x.rule)}</div>${x.note&&x.note!==x.rule?`<div class="help">${esc(x.note)}</div>`:''}${x.structure?`<div class="st">${esc(x.structure)}</div>`:''}${exHtml(x.examples)}</div>`).join(''):'<div class="empty">🎉 اشتباه گرامری پیدا نشد.</div>';
 if(tab==='vocab')body=v.length?v.map((x,i)=>`<div class="card"><div class="wr"><s>${esc(x.wrong)}</s>${x.right&&x.right.length?' → <u>'+x.right.map(esc).join(' / ')+'</u>':''}</div>${x.ctx?`<div class="ctx">${esc(x.ctx)}</div>`:''}<div class="help">${x.kind==='spelling'?'🔤 املا':'💬 انتخاب واژه'} — ${esc(x.note)}</div>${x.kind==='spelling'?`<button class="btn sm alt" data-ign="${i}">این کلمه درست است (نادیده بگیر)</button>`:''}</div>`).join(''):'<div class="empty">🎉 اشتباه لغوی پیدا نشد.</div>';
 if(tab==='fixed')body=`<div class="fixed">${esc(r.corrected||r.text)}</div><div class="bar"><button class="btn sm" id="use">جایگزین متن کن</button><button class="btn sm alt" id="cp">کپی</button></div>`;
 o.innerHTML=`<div style="margin:0 6px"><span class="badge ${r.engine}">موتور: ${eng}</span> ${(r.notes||[]).map(n=>`<div class="help">⚠️ ${esc(n)}</div>`).join('')}${r.engine==='offline'?'<div class="help">حالت آفلاین فقط خطاهای رایج را می‌گیرد؛ برای بررسی دقیق‌تر کلید AI در تنظیمات بگذار یا به اینترنت وصل شو.</div>':''}</div>${tabs}<div class="res">${body}</div>`;
 o.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>{tab=b.dataset.t;showRes()});
 o.querySelectorAll('[data-ign]').forEach(b=>b.onclick=()=>{const w=v[+b.dataset.ign].wrong.toLowerCase();if(!S.ignored.includes(w))S.ignored.push(w);r.vocab.splice(+b.dataset.ign,1);save();showRes()});
 const u=$('#use');if(u)u.onclick=()=>{$('#txt').value=r.corrected;S.draft=r.corrected;save();last=null;$('#out').innerHTML='';toast('متن جایگزین شد')};
 const c=$('#cp');if(c)c.onclick=()=>{try{navigator.clipboard.writeText(r.corrected);toast('کپی شد')}catch{toast('کپی نشد')}};
}
// ---- history
function vHistory(){
 const m=$('#main');
 m.innerHTML=`<div class="page plain"><h2>🗂 تاریخچه یادداشت‌ها</h2>${S.entries.length?S.entries.map(e=>`<div class="card"><div class="ex" style="white-space:pre-wrap">${esc(e.text.slice(0,260))}${e.text.length>260?'…':''}</div><div class="help">${new Date(e.ts).toLocaleString('fa-IR')}</div><button class="btn sm" data-o="${e.id}">باز کردن</button> <button class="btn sm bad" data-d="${e.id}">حذف</button></div>`).join(''):'<div class="empty">هنوز چیزی ذخیره نکرده‌ای.</div>'}</div>`;
 m.querySelectorAll('[data-o]').forEach(b=>b.onclick=()=>{const e=S.entries.find(x=>x.id==b.dataset.o);S.draft=e.text;last=e.res;save();go('write')});
 m.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>{if(confirm('حذف شود؟')){S.entries=S.entries.filter(x=>x.id!=b.dataset.d);save();vHistory()}});
}
// ---- words
let showStop=false;
async function vWords(){
 await loadDict();
 const texts=[...new Set([S.draft||'',...S.entries.map(e=>e.text)])].filter(Boolean);
 const list=countWords(texts,showStop).slice(0,200);
 const m=$('#main');
 m.innerHTML=`<div class="page plain"><h2>📚 پرتکرارترین کلمات تو</h2><label class="f"><input type="checkbox" id="stp" ${showStop?'checked':''}> کلمات رایج (the, is, a …) هم نشان داده شود</label>
 <div class="bar"><button class="btn sm ok" id="addall">➕ همهٔ کلمات برتر به لایتنر</button></div>
 ${list.length?list.map(([w,n])=>`<div class="row" data-w="${w}"><div class="w">${esc(w)}</div><div class="fa">${esc((S.info[w]||{}).fa||'')}</div><span class="n">${n}×</span></div>`).join(''):'<div class="empty">اول چند متن بنویس (یا ذخیره کن) تا کلماتت شمرده شود.</div>'}</div>`;
 $('#stp').onchange=e=>{showStop=e.target.checked;vWords()};
 $('#addall').onclick=()=>{let c=0;for(const [w] of list.slice(0,30))if(addCard(w))c++;toast(c+' کارت جدید اضافه شد')};
 m.querySelectorAll('.row').forEach(r=>r.onclick=()=>wordDetail(r.dataset.w,texts));
}
function addCard(w){if(S.cards[w])return false;S.cards[w]={box:1,due:Date.now(),added:Date.now()};save();return true}
async function fillInfo(w){
 if(S.info[w]&&S.info[w].fa)return S.info[w];
 let info=null;
 if(aiConfigured(S.settings)){try{const r=await aiWordInfo(S.settings,[w]);info=r[w]||Object.values(r)[0]}catch{}}
 if(!info){try{info={fa:await myMemory(w)}}catch{}}
 if(info){S.info[w]=info;save()}
 return info;
}
async function wordDetail(w,texts){
 const conc=concordance(texts,w,8);
 modal(`<h2 style="margin:0;font-family:var(--hand);font-size:34px;direction:ltr">${esc(w)}</h2><div id="pic"></div><div id="mean" class="help">⏳ در حال یافتن معنی…</div><div class="bar"><button class="btn sm ok" id="tocard">➕ به لایتنر</button><button class="btn sm alt" id="gen">✨ جملات بیشتر</button></div><div id="sents"></div><div class="tt" style="font-weight:700;color:#7a3b1d">جمله‌های خودت با این کلمه:</div>${conc.length?conc.map(s=>`<div class="ex">${esc(s)}</div>`).join(''):'<div class="help">موردی نیست.</div>'}`);
 $('#tocard').onclick=()=>toast(addCard(w)?'به لایتنر اضافه شد':'قبلاً اضافه شده');
 const drawS=()=>{const l=S.sents[w];$('#sents').innerHTML=l&&l.length?'<div class="tt" style="font-weight:700;color:#7a3b1d">جمله‌های ساخته‌شده:</div>'+exHtml(l):''};drawS();
 $('#gen').onclick=async()=>{
  if(!aiConfigured(S.settings))return toast('برای ساخت جمله، کلید AI را در تنظیمات وارد کن. بدون AI فقط جمله‌های خودت نمایش داده می‌شود.');
  $('#gen').disabled=true;try{const r=await aiSentences(S.settings,[w]);S.sents[w]=r[w]||Object.values(r)[0]||[];save();drawS()}catch(e){toast(e.message)}$('#gen').disabled=false};
 fillInfo(w).then(i=>{const el=$('#mean');if(!el)return;el.innerHTML=i?`<b style="font-size:16px">${esc(i.fa||'')}</b> ${i.pos?'<span class="badge">'+esc(i.pos)+'</span>':''}${i.ex?`<div class="ex">${esc(i.ex)}<small>${esc(i.exfa||'')}</small></div>`:''}`:'معنی پیدا نشد (اینترنت یا کلید AI لازم است).'});
 getPic(w).then(p=>{const el=$('#pic');if(!el)return;el.innerHTML=p?`<img class="pic" src="${p.data}"><div class="credit">${esc(p.credit)}</div>`:'<div class="pic ph">✏️</div><div class="credit">تصویری پیدا نشد (برای اسم‌های ملموس بهتر کار می‌کند)</div>'});
}
// ---- leitner
const INTERVALS=[0,1,2,4,7,14];let lbox=0,flip=false,cur=null;
function dueCards(){const now=Date.now();return Object.entries(S.cards).filter(([w,c])=>c.due<=now&&(!lbox||c.box===lbox)).map(([w])=>w)}
function vLeitner(){
 const counts=[0,0,0,0,0,0],due=[0,0,0,0,0,0],now=Date.now();
 for(const c of Object.values(S.cards)){counts[c.box]++;if(c.due<=now)due[c.box]++}
 const total=Object.keys(S.cards).length;
 $('#main').innerHTML=`<div class="page plain"><h2>📦 جعبهٔ لایتنر</h2><div class="lbox">${[1,2,3,4,5].map(i=>`<button class="lb ${lbox===i?'on':''} ${due[i]?'due':''}" data-b="${i}"><b>${counts[i]}</b><span>جعبه ${i}<br>هر ${INTERVALS[i]} روز</span></button>`).join('')}</div>
 <div class="help">${total?`${total} کارت — برای مرور: ${dueCards().length}`:'هنوز کارتی نیست. از صفحهٔ «کلمات» کلمه اضافه کن.'}</div><div id="fl"></div>
 <div class="bar"><button class="btn sm alt" id="manual">+ افزودن کلمهٔ دستی</button></div></div>`;
 document.querySelectorAll('.lb').forEach(b=>b.onclick=()=>{lbox=lbox===+b.dataset.b?0:+b.dataset.b;vLeitner()});
 $('#manual').onclick=()=>{const w=(prompt('کلمهٔ انگلیسی:')||'').trim().toLowerCase();if(/^[a-z' -]{2,}$/.test(w)){addCard(w);vLeitner()}};
 nextCard();
}
function nextCard(){
 const el=$('#fl');if(!el)return;const d=dueCards();
 if(!d.length){el.innerHTML='<div class="empty">🎉 فعلاً چیزی برای مرور نیست.</div>';cur=null;return}
 cur=d[Math.floor(Math.random()*d.length)];flip=false;drawCard();
}
async function drawCard(){
 const el=$('#fl');if(!el||!cur)return;
 const i=S.info[cur]||{};
 el.innerHTML=`<div class="card flash" id="fc"><div class="big">${esc(cur)}</div>${flip?`<div style="font-size:20px">${esc(i.fa||'(معنی ثبت نشده)')}</div>${i.ex?`<div class="ex">${esc(i.ex)}</div>`:''}`:'<div class="help">برای دیدن معنی لمس کن</div>'}<div id="cp2"></div></div>${flip?`<div class="bar"><button class="btn bad" id="no" style="flex:1">❌ بلد نبودم</button><button class="btn ok" id="yes" style="flex:1">✅ بلد بودم</button></div>`:''}`;
 $('#fc').onclick=async()=>{if(!flip){flip=true;if(!S.info[cur]||!S.info[cur].fa)await fillInfo(cur);drawCard()}};
 getPic(cur).then(p=>{const c=$('#cp2');if(c&&p)c.innerHTML=`<img class="pic" src="${p.data}">`});
 if(flip){
  const done=ok=>{const c=S.cards[cur];c.box=ok?Math.min(5,c.box+1):1;c.due=Date.now()+INTERVALS[c.box]*86400000;save();vLeitner()};
  $('#yes').onclick=()=>done(true);$('#no').onclick=()=>done(false);
 }
}
// ---- settings
function vSettings(){
 const s=S.settings;
 $('#main').innerHTML=`<div class="page plain"><h2>⚙️ تنظیمات</h2>
 <div class="tt" style="font-weight:700">🤖 هوش مصنوعی (اختیاری)</div>
 <div class="help">اگر کلید بگذاری، بررسی دقیق‌تر و جملهٔ نمونه می‌گیری. کلید فقط روی همین گوشی می‌ماند و در پشتیبان ذخیره نمی‌شود. اگر کلید نباشد یا قطع شود، LanguageTool و بعد حالت آفلاین استفاده می‌شود.</div>
 <label class="f">سرویس</label><select class="sel" id="pre">${[['openai','OpenAI'],['xai','xAI (Grok)'],['openrouter','OpenRouter'],['custom','سفارشی']].map(([k,n])=>`<option value="${k}" ${s.preset===k?'selected':''}>${n}</option>`).join('')}</select>
 <label class="f">آدرس API</label><input class="sel" id="base" dir="ltr" value="${esc(s.aiBase)}">
 <label class="f">نام مدل</label><input class="sel" id="model" dir="ltr" value="${esc(s.aiModel)}">
 <label class="f">کلید API</label><input class="sel" id="key" dir="ltr" type="password" value="${esc(s.aiKey)}" placeholder="sk-...">
 <div class="bar"><button class="btn sm" id="test">🔌 تست اتصال</button></div><div id="tres" class="help"></div>
 <label class="f"><input type="checkbox" id="lt" ${s.useLT?'checked':''}> استفاده از LanguageTool آنلاین (رایگان) وقتی AI نیست</label>
 <div class="tt" style="font-weight:700;margin-top:14px">🖋 ظاهر</div>
 <label class="f">قلم دست‌نویس</label><select class="sel" id="font">${['Caveat','Kalam','PatrickHand'].map(f=>`<option ${s.font===f?'selected':''}>${f}</option>`).join('')}</select>
 <label class="f">اندازهٔ نوشته: <span id="szv">${s.size}</span></label><input type="range" id="size" min="20" max="36" value="${s.size}" style="width:100%">
 <label class="f"><input type="checkbox" id="night" ${s.night?'checked':''}> کاغذ شب (تیره)</label>
 <div class="tt" style="font-weight:700;margin-top:14px">💾 پشتیبان</div>
 <div class="bar"><button class="btn sm" id="bk">ذخیرهٔ فایل پشتیبان</button><button class="btn sm alt" id="rs">بازگردانی از فایل</button></div>
 <input type="file" id="rsf" accept=".json,application/json" hidden></div>`;
 const g=i=>$('#'+i);
 g('pre').onchange=()=>{const p=PRESETS[g('pre').value];s.preset=g('pre').value;if(p[0]){g('base').value=p[0];g('model').value=p[1];s.aiBase=p[0];s.aiModel=p[1]}save()};
 g('base').oninput=()=>{s.aiBase=g('base').value.trim();save()};
 g('model').oninput=()=>{s.aiModel=g('model').value.trim();save()};
 g('key').oninput=()=>{s.aiKey=g('key').value.trim();save()};
 g('lt').onchange=()=>{s.useLT=g('lt').checked;save()};
 g('font').onchange=()=>{s.font=g('font').value;save();applyLook()};
 g('size').oninput=()=>{s.size=+g('size').value;g('szv').textContent=s.size;save();applyLook()};
 g('night').onchange=()=>{s.night=g('night').checked;save();applyLook()};
 g('test').onclick=async()=>{
  g('tres').textContent='⏳…';
  try{const r=await aiChat(s,[{role:'user',content:'Reply with the single word: ok'}]);g('tres').textContent='✅ وصل شد: '+r.slice(0,40)}catch(e){g('tres').textContent='❌ '+e.message}};
 g('bk').onclick=()=>{
  const copy=JSON.parse(JSON.stringify(S));copy.settings.aiKey='';
  const data=JSON.stringify(copy);
  if(AND&&AND.saveFile)AND.saveFile('english-note-backup.json',data);
  else{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));a.download='english-note-backup.json';a.click()}
 };
 g('rs').onclick=()=>g('rsf').click();
 g('rsf').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{restore(await f.text())}catch(x){toast('فایل معتبر نیست')}};
}
function restore(txt){
 const j=JSON.parse(txt);
 if(!j||!Array.isArray(j.entries)||typeof j.cards!=='object')throw new Error('bad');
 const key=S.settings.aiKey;
 S=Object.assign({},DEF,j);S.settings=Object.assign({},DEF.settings,j.settings||{});S.settings.aiKey=key;
 save();applyLook();toast('بازگردانی شد');go('settings');
}
window.restoreFromText=t=>{try{restore(t)}catch{toast('فایل معتبر نیست')}};
applyLook();go('write');
window.onSaved=ok=>toast(ok?'فایل ذخیره شد':'ذخیره نشد');
