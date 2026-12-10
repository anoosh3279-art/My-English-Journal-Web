'use strict';
// ---------- network (native bridge in the app, fetch in the browser)
const AND=window.Android;
const waiting={};
function http(url,o={}){
 const {method='GET',headers={},body='',timeout=25000}=o;
 if(AND&&AND.http){
  return new Promise((res,rej)=>{
   const id=Math.random().toString(36).slice(2);
   const t=setTimeout(()=>{delete waiting[id];rej(new Error('timeout'))},timeout);
   waiting[id]={res:v=>{clearTimeout(t);res(v)},rej:e=>{clearTimeout(t);rej(e)}};
   AND.http(id,method,url,JSON.stringify(headers),body);
  });
 }
 const c=new AbortController(),t=setTimeout(()=>c.abort(),timeout);
 return fetch(url,{method,headers,body:method==='GET'?undefined:body,signal:c.signal}).then(async r=>({status:r.status,body:await r.text()})).finally(()=>clearTimeout(t));
}
window.onHttp=(id,status,body)=>{const w=waiting[id];if(!w)return;delete waiting[id];status>0?w.res({status,body}):w.rej(new Error(body||'network'))};
function imageData(url){
 if(AND&&AND.image){
  return new Promise((res,rej)=>{
   const id=Math.random().toString(36).slice(2);
   const t=setTimeout(()=>{delete waiting[id];rej(new Error('timeout'))},25000);
   waiting[id]={res:v=>{clearTimeout(t);res(v)},rej:e=>{clearTimeout(t);rej(e)}};
   AND.image(id,url);
  });
 }
 return fetch(url,{mode:'cors'}).then(r=>{if(!r.ok)throw new Error('http');return r.blob()}).then(b=>new Promise((res,rej)=>{const f=new FileReader();f.onload=()=>res({body:f.result});f.onerror=rej;f.readAsDataURL(b)}));
}
window.onImage=(id,data)=>{const w=waiting[id];if(!w)return;delete waiting[id];data?w.res({body:data}):w.rej(new Error('image'))};

// ---------- dictionary (loaded on demand)
let DICT=null,RANK=null,dictLoading=null;
function loadScript(src){return new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.onload=res;s.onerror=()=>rej(new Error('load '+src));document.head.appendChild(s)})}
async function loadDict(){
 if(DICT)return DICT;
 if(dictLoading)return dictLoading;
 dictLoading=(async()=>{
  try{
   await loadScript('freq.js');
   RANK=new Map(String(window.FREQ).split(' ').map((w,i)=>[w,i]));
   await loadScript('words.js');
   const bin=Uint8Array.from(atob(window.WORDS_GZ),c=>c.charCodeAt(0));
   const text=await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
   DICT=new Set(text.split('\n'));
   window.WORDS_GZ=null;
  }catch(e){DICT=new Set(RANK?[...RANK.keys()]:[]);}
  for(const w of ['a','i','am','is','an','as','at','be','by','do','go','he','if','in','it','me','my','no','of','on','or','so','to','up','us','we','ok'])DICT.add(w);
  return DICT;
 })();
 return dictLoading;
}
const inDict=w=>DICT&&DICT.has(w);

// ---------- tokens
const WORD_RE=/[A-Za-z]+(?:['’][A-Za-z]+)*/g;
function tokenize(text){
 const out=[];let m;WORD_RE.lastIndex=0;
 while((m=WORD_RE.exec(text)))out.push({w:m[0],l:m[0].toLowerCase().replace(/’/g,"'"),i:m.index,e:m.index+m[0].length});
 return out;
}
const flat=s=>s.replace(/['’]/g,'');
function third(v){
 if(v==='have')return 'has';if(v==='do')return 'does';if(v==='go')return 'goes';
 if(/[^aeiou]y$/.test(v))return v.slice(0,-1)+'ies';
 if(/(s|sh|ch|x|z|o)$/.test(v))return v+'es';
 return v+'s';
}
function vowelSound(w){
 w=w.toLowerCase();
 if(/^(hour|honest|honou?r|heir)/.test(w))return true;
 if(/^(one|once|uni(?!m|n)|use|usu|uti|ura|uro|euro|eu|ubiq|uk|ufo)/.test(w))return false;
 return /^[aeiou]/.test(w);
}
function baseFromEd(w){
 const c=[];
 if(w.endsWith('ied'))c.push(w.slice(0,-3)+'y');
 if(w.endsWith('ed')){c.push(w.slice(0,-2));c.push(w.slice(0,-1));if(/(.)\1ed$/.test(w))c.push(w.slice(0,-3))}
 return c.find(x=>inDict(x)&&x.length>2)||null;
}
function sentenceStarts(text){
 const set=new Set([0]);const re=/[.!?]+\s+/g;let m;
 while((m=re.exec(text)))set.add(m.index+m[0].length);
 return set;
}

// ---------- spelling
function edits1(w){
 const L='abcdefghijklmnopqrstuvwxyz',out=new Set();
 for(let i=0;i<=w.length;i++){
  const a=w.slice(0,i),b=w.slice(i);
  if(b)out.add(a+b.slice(1));
  if(b.length>1)out.add(a+b[1]+b[0]+b.slice(2));
  for(const c of L){if(b)out.add(a+c+b.slice(1));out.add(a+c+b)}
 }
 return out;
}
function suggest(w){
 w=w.toLowerCase();
 const pick=set=>[...set].filter(x=>inDict(x)).sort((a,b)=>(RANK.get(a)??99999)-(RANK.get(b)??99999)||a.length-b.length);
 const e1=edits1(w);let c=pick(e1);
 if(c.length<3&&w.length>4){const e2=new Set();for(const x of e1)for(const y of edits1(x))e2.add(y);c=[...new Set(c.concat(pick(e2).slice(0,6)))]}
 return c.slice(0,4);
}
function spellIssues(text,toks,known){
 const out=[],starts=sentenceStarts(text);
 for(const t of toks){
  const l=t.l;
  if(CONTRACTIONS.has(l))continue;
  if(l.includes("'")){const [b,s]=l.split("'");if(inDict(b)&&['s','re','ve','ll','d','m','t'].includes(s))continue;if(b.endsWith('n')&&s==='t'&&inDict(b.slice(0,-1)))continue}
  if(inDict(l)||known.has(l))continue;
  if(/^[A-Z]/.test(t.w)&&!starts.has(t.i))continue;
  if(/^[A-Z]{2,}$/.test(t.w))continue;
  if(inDict(l.replace(/s$/,''))||inDict(l.replace(/es$/,''))||inDict(l.replace(/ed$/,''))||inDict(l.replace(/ing$/,''))&&l.length>5)continue;
  const sug=suggest(l.replace(/['’]/g,''));
  out.push({off:t.i,len:t.e-t.i,wrong:t.w,right:sug,kind:'spelling'});
 }
 return out;
}

// ---------- offline grammar rules
function grammarIssues(text,toks){
 const out=[];
 const add=(a,b,right,topic,extra={})=>out.push(Object.assign({off:toks[a].i,len:toks[b].e-toks[a].i,wrong:text.slice(toks[a].i,toks[b].e),right,topic,kind:'grammar'},extra));
 const starts=sentenceStarts(text);
 const f=i=>toks[i]?flat(toks[i].l):'';
 for(let i=0;i<toks.length;i++){
  const w=f(i),p=f(i-1),pp=f(i-2),n=f(i+1);
  const tight=toks[i+1]&&/^[ ]{1}$/.test(text.slice(toks[i].e,toks[i+1].i));
  // to be
  if(p==='i'&&(w==='is'||w==='are'))add(i-1,i,'I am','be');
  else if((p==='you'||p==='we'||p==='they')&&(w==='is'||w==='was'&&p!=='i'))add(i-1,i,toks[i-1].w+(w==='is'?' are':' were'),'be');
  else if((p==='this'||p==='that')&&(w==='are'||w==='were'))add(i-1,i,toks[i-1].w+(w==='are'?' is':' was'),'be');
  else if((p==='these'||p==='those')&&(w==='is'||w==='was'))add(i-1,i,toks[i-1].w+(w==='is'?' are':' were'),'be');
  else if((p==='he'||p==='she'||p==='it')&&w==='are')add(i-1,i,toks[i-1].w+' is','be');
  else if((p==='he'||p==='she'||p==='it')&&(w==='dont'))add(i-1,i,toks[i-1].w+" doesn't",'sv');
  else if((p==='you'||p==='we'||p==='they'||p==='i')&&w==='has'&&!AUX_BEFORE.has(pp))add(i-1,i,toks[i-1].w+' have','have');
  else if(SUBJ3.has(p)&&!AUX_BEFORE.has(pp)&&COMMON_VERBS.has(w)&&!w.endsWith('s')&&!(tokens_isQuestionStart(text,toks,i-1)))add(i-1,i,toks[i-1].w+' '+third(w),w==='have'?'have':'sv');
  // a / an
  if((w==='a'||w==='an')&&n&&tight){const v=vowelSound(toks[i+1].w);if(w==='a'&&v)add(i,i+1,'an '+toks[i+1].w,'art');else if(w==='an'&&!v)add(i,i+1,'a '+toks[i+1].w,'art')}
  // after auxiliaries / to
  const auxSet=['did','didnt','does','doesnt','do','dont','can','could','will','would','should','must','may','might','shall','cant','cannot','wont','couldnt','wouldnt','shouldnt','to'];
  let vi=-1;
  if(auxSet.includes(w))vi=i+1;
  if((w==='did'||w==='does'||w==='do'||w==='didnt'||w==='doesnt'||w==='dont')&&SUBJ3.has(f(i+1))||['i','you','we','they'].includes(f(i+1))&&['did','does','do'].includes(w))vi=i+2;
  if(vi>0&&toks[vi]&&vi===i+1||vi>0&&toks[vi]){
   const v=f(vi),vt=toks[vi];
   if(w==='to'&&v==='to')continue;
   const prevTo=w==='to';
   if(IRREG_PAST[v]&&IRREG_PAST[v]!==v){add(vi,vi,IRREG_PAST[v],prevTo?'to_inf':'aux_base')}
   else if(v.endsWith('ed')&&v.length>4){const b=baseFromEd(v);if(b&&(!prevTo||COMMON_VERBS.has(b)))add(vi,vi,b,prevTo?'to_inf':'aux_base')}
   else if(!prevTo&&v.endsWith('s')&&!v.endsWith('ss')&&COMMON_VERBS.has(v.slice(0,-1)))add(vi,vi,v.slice(0,-1),'aux_base');
   else if(!prevTo&&['does','did','do','doesnt','didnt','dont'].includes(w)===false&&false){}
  }
  // modal + to
  if(['can','could','should','must','might','may','will','would','shall'].includes(w)&&n==='to'&&tight)add(i,i+1,toks[i].w,'modal');
  // should of
  if(['should','could','would','must','might'].includes(w)&&n==='of'&&tight)add(i,i+1,toks[i].w+' have','modal_of');
  // comparatives
  if((w==='more'||w==='most')&&COMPARATIVES.has(n)&&tight)add(i,i+1,toks[i+1].w,'comp');
  // its / it's
  if(w==='its'&&['a','an','not','been','very','so','too','really','just','always','never','also','still','going','okay','ok','easy','hard','good','bad','important','late','true','possible'].includes(n))add(i,i,"it's",'its');
  if(w==="it's"&&['own','color','colour','name','size','shape','owner','purpose','tail','top','bottom'].includes(n))add(i,i,'its','its');
  // your / you're, their / there
  if(w==='your'&&['welcome','going','coming','doing','being','not','a','an','so','very','really','right','wrong','always','never','just','too','are'].includes(n))add(i,i,n==='are'?'you':"you're",'your');
  if(w==='their'&&['is','are','was','were'].includes(n))add(i,i,'there','there');
  // than / too
  if(w==='then'&&(COMPARATIVES.has(p)||['more','less','rather','other'].includes(p)))add(i,i,'than','than');
  if(w==='to'&&['much','many','late','early','long','big','small','hard','fast','good','bad','far','little','few','expensive','cheap','old','young','hot','cold'].includes(n)&&!['want','need','have','going','try','how'].includes(p))add(i,i,'too','too');
  // capital I and sentence start
  if(toks[i].w==='i')add(i,i,'I','cap');
  else if(/^i['’](m|ll|ve|d)$/.test(toks[i].w))add(i,i,'I'+toks[i].w.slice(1),'cap');
  else if(starts.has(toks[i].i)&&/^[a-z]/.test(toks[i].w))add(i,i,toks[i].w[0].toUpperCase()+toks[i].w.slice(1),'cap');
  // uncountable plural
  if(UNCOUNTABLE_PL[w])add(i,i,UNCOUNTABLE_PL[w],'uncount');
  // this/these, a + plural
  if((w==='this'||w==='that')&&PLURAL_ONLY.has(n))add(i,i+1,(w==='this'?'these ':'those ')+toks[i+1].w,'thispl');
  if((w==='a'||w==='an')&&PLURAL_ONLY.has(n)&&tight)add(i,i+1,toks[i+1].w.replace(/s$/,''),'thispl');
  // much/many
  if(w==='much'&&PLURAL_ONLY.has(n))add(i,i,'many','much');
  if(w==='many'&&UNCOUNT_NOUNS.has(n))add(i,i,'much','much');
  // have + wrong form
  if(['have','has','had','havent','hasnt','hadnt'].includes(w)){
   let j=i+1;if(['never','already','just','ever','always','still','not','also'].includes(f(j)))j++;
   const v=f(j);
   if(toks[j]&&PAST_TO_PART[v])add(j,j,PAST_TO_PART[v],'pp');
   else if(toks[j]&&PAST_PART[v]&&!(w==='have'&&false))add(j,j,PAST_PART[v],'pp');
  }
  // repeated word
  if(n===w&&/^[a-z]+$/.test(w)&&tight&&!['had','that','is','very'].includes(w))add(i,i+1,toks[i].w,'rep');
 }
 // text-level patterns
 const reTexts=[
  [/\b(should|could|would) of\b/gi,null],
 ];
 const neg=/\b(don['’]?t|doesn['’]?t|didn['’]?t|can['’]?t|won['’]?t|isn['’]?t|aren['’]?t|wasn['’]?t|weren['’]?t|haven['’]?t|hasn['’]?t|never)\s+(?:\w+\s+){0,2}?(nothing|nobody|no one|nowhere)\b/gi;
 let m;
 while((m=neg.exec(text))){
  const fix={nothing:'anything',nobody:'anybody','no one':'anyone',nowhere:'anywhere'}[m[2].toLowerCase()];
  const a=m.index+m[0].length-m[2].length;
  out.push({off:a,len:m[2].length,wrong:m[2],right:fix,topic:'neg2',kind:'grammar',ctx:m[0]});
 }
 const whq=/(^|[.!?]\s+)(what|where|when|why|how|who)\s+(you|he|she|they|we)\s+([a-z]+)[^.!?]*\?/gi;
 while((m=whq.exec(text))){
  if(['are','is','was','were','do','does','did','can','will'].includes(m[4].toLowerCase()))continue;
  const a=m.index+m[1].length;
  out.push({off:a,len:m[2].length+1+m[3].length,wrong:text.slice(a,a+m[2].length+1+m[3].length),right:m[2]+' do '+m[3].toLowerCase(),topic:'wh',kind:'grammar'});
 }
 for(const [re,fn,note] of PREP_FIX){
  const r=new RegExp(re.source,'gi');
  while((m=r.exec(text))){
   const right=fn(m);if(!right||right.toLowerCase()===m[0].toLowerCase())continue;
   out.push({off:m.index,len:m[0].length,wrong:m[0],right,topic:'prep',kind:'grammar',note});
  }
 }
 const t=text.trim();
 if(t.length>12&&!/[.!?…"”')]$/.test(t)){
  const e=text.lastIndexOf(t[t.length-1])+1;
  out.push({off:e,len:0,wrong:t.slice(-12),right:t.slice(-12)+'.',topic:'punct',kind:'grammar',caret:true});
 }
 return out;
}
function tokens_isQuestionStart(text,toks,i){return false}
function vocabIssues(text){
 const out=[];let m;
 for(const [re,fn,note] of COLLOC){
  const r=new RegExp(re.source,'gi');
  while((m=r.exec(text))){const right=fn(m);if(right)out.push({off:m.index,len:m[0].length,wrong:m[0],right:[right],kind:'word_choice',note})}
 }
 return out;
}
function fixCase(x,text){
 const arr=Array.isArray(x.right);let r=arr?x.right[0]:x.right;
 if(typeof r!=='string'||!r)return x;
 const starts=sentenceStarts(text);
 if(/^i /.test(r)||r==='i')r='I'+r.slice(1);
 if(r&&/[a-z]/.test(r[0])&&(/[A-Z]/.test(x.wrong[0]||'')||starts.has(x.off)))r=r[0].toUpperCase()+r.slice(1);
 if(arr)x.right=[r].concat(x.right.slice(1));else x.right=r;
 return x;
}
function dedupe(list){
 const used=[];
 return list.sort((a,b)=>a.off-b.off||b.len-a.len).filter(x=>{
  if(used.some(u=>x.off<u.off+u.len&&u.off<x.off+Math.max(x.len,1)&&!(u.caret&&!x.caret&&false)))return false;
  used.push(x);return true;
 });
}
async function checkOffline(text,known){
 await loadDict();
 const toks=tokenize(text);
 const g=grammarIssues(text,toks),v=vocabIssues(text),s=spellIssues(text,toks,known||new Set());
 const all=dedupe(g.concat(v,s)).map(x=>fixCase(x,text));
 const grammar=[],vocab=[];
 for(const x of all){
  const sent=sentenceAround(text,x.off);
  if(x.kind==='grammar'){const T=TOPICS[x.topic]||TOPICS.generic;
   grammar.push({wrong:x.wrong,right:Array.isArray(x.right)?x.right[0]:x.right,title:T.t,rule:T.r,structure:T.s,examples:T.e.map(([en,fa])=>({en,fa})),note:x.note||'',ctx:sent,off:x.off,len:x.len,caret:!!x.caret})}
  else vocab.push({wrong:x.wrong,right:Array.isArray(x.right)?x.right:[x.right],kind:x.kind,note:x.note||(x.kind==='spelling'?'این کلمه در فرهنگ لغت پیدا نشد. املای آن را بررسی کن.':''),ctx:sent,off:x.off,len:x.len});
 }
 return {engine:'offline',grammar,vocab,corrected:applyFixes(text,[...grammar.filter(g=>!g.caret),...vocab.filter(v=>v.kind==='spelling'&&v.right[0])].map(x=>({off:x.off,len:x.len,right:Array.isArray(x.right)?x.right[0]:x.right})))};
}
function sentenceAround(text,off){
 let a=off;while(a>0&&!/[.!?\n]/.test(text[a-1]))a--;
 let b=off;while(b<text.length&&!/[.!?\n]/.test(text[b]))b++;
 return text.slice(a,Math.min(text.length,b+1)).trim();
}
function applyFixes(text,fixes){
 let out=text;
 for(const f of fixes.filter(x=>x.right!=null).sort((a,b)=>b.off-a.off))out=out.slice(0,f.off)+f.right+out.slice(f.off+f.len);
 return out;
}

// ---------- LanguageTool
const LT_VOCAB=/^(TYPOS|STYLE|REDUNDANCY|WORDINESS|COLLOCATIONS|CONFUSED_WORDS|SEMANTICS|PLAIN_ENGLISH|REPETITIONS_STYLE|NONSTANDARD_PHRASES|MISC)$/;
function topicForLT(m){
 const id=(m.rule&&m.rule.id)||'',msg=(m.message||'').toLowerCase();
 if(/AGREEMENT|SUBJECT_VERB|HE_VERB|THIRD_PERSON|NON3PRS|PRP_VB|DT_NN|NNS_|PLURAL/.test(id)||/agree|third.person/.test(msg))return 'agree';
 if(/^EN_A_VS_AN|A_AN/.test(id))return 'art';
 if(/ITS_IT|ITS_/.test(id))return 'its';
 if(/YOUR_YOU|YOUR_/.test(id))return 'your';
 if(/THEIR_THERE|THERE_/.test(id))return 'there';
 if(/THAN_THEN|THEN_THAN/.test(id))return 'than';
 if(/\bTO_TOO|TOO_/.test(id)||/^TO_TOO/.test(id))return 'too';
 if(/I_LOWERCASE|UPPERCASE|LOWERCASE|CAPITAL/.test(id))return 'cap';
 if(/COMMA|CONJUNCTION/.test(id)||/comma/.test(msg))return 'comma';
 if(/DOUBLE_NEG|NEGATION/.test(id))return 'neg2';
 if(/MUCH_MANY|MANY_MUCH/.test(id))return 'much';
 if(/COMPARATIVE|SUPERLATIVE|MORE_BETTER/.test(id))return 'comp';
 if(/PRESENT_PERFECT|PERFECT|HAVE_PART|PAST_PART|PERFECT_TENSE|HAVE_VB/.test(id))return 'pp';
 if(/TENSE|VERB_FORM|DID_BASEFORM|MODAL|BASEFORM|TO_VB|NON_STANDARD|IRREGULAR/.test(id))return /MODAL|BASEFORM|DID_/.test(id)?'aux_base':'tense';
 if(/PREPOSITION|IN_ON_AT|PRP_|DEPEND_ON|INTERESTED/.test(id)||/preposition/.test(msg))return 'prep';
 if(/WORD_REPEAT|REPEAT/.test(id))return 'rep';
 if(/PUNCT|SENT_END|END_PUNCT|MISSING_PERIOD/.test(id))return 'punct';
 if(/UNCOUNT|INFORMATION|ADVICE/.test(id))return 'uncount';
 if(/CONFUS|AFFECT_EFFECT|LOOSE_LOSE|SEEM_SEEN/.test(id))return 'conf';
 return 'generic';
}
async function checkLT(text){
 const r=await http('https://api.languagetool.org/v2/check',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'},body:'language=en-US&text='+encodeURIComponent(text),timeout:25000});
 if(r.status!==200)throw new Error('LT '+r.status);
 const j=JSON.parse(r.body),grammar=[],vocab=[];
 for(const m of j.matches||[]){
  const wrong=text.substr(m.offset,m.length),reps=(m.replacements||[]).slice(0,4).map(x=>x.value);
  const cat=(m.rule&&m.rule.category&&m.rule.category.id)||'',it=(m.rule&&m.rule.issueType)||'';
  const ctx=sentenceAround(text,m.offset);
  if(cat==='TYPOS'||it==='misspelling')vocab.push({wrong,right:reps,kind:'spelling',note:'املای این کلمه درست نیست.',ctx,off:m.offset,len:m.length});
  else if(LT_VOCAB.test(cat)&&cat!=='MISC')vocab.push({wrong,right:reps,kind:'word_choice',note:m.message||'',ctx,off:m.offset,len:m.length});
  else{const id=topicForLT(m),T=TOPICS[id]||TOPICS.generic;
   grammar.push({wrong,right:reps[0]||'',alts:reps.slice(1),title:T.t,rule:T.r,structure:T.s,examples:T.e.map(([en,fa])=>({en,fa})),note:m.message||'',ctx,off:m.offset,len:m.length})}
 }
 const fixes=[...grammar,...vocab].filter(x=>(Array.isArray(x.right)?x.right[0]:x.right)).map(x=>({off:x.off,len:x.len,right:Array.isArray(x.right)?x.right[0]:x.right}));
 return {engine:'lt',grammar,vocab,corrected:applyFixes(text,fixes)};
}

// ---------- AI (any OpenAI-compatible service)
function aiConfigured(s){return !!(s.aiKey&&s.aiBase&&s.aiModel)}
async function aiChat(s,messages){
 const base=s.aiBase.replace(/\/+$/,'');
 const r=await http(base+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+s.aiKey},body:JSON.stringify({model:s.aiModel,messages,temperature:0.2}),timeout:60000});
 if(r.status===401||r.status===403)throw new Error('کلید AI پذیرفته نشد (کد '+r.status+').');
 if(r.status===429)throw new Error('سهمیهٔ AI تمام شده یا درخواست‌ها زیاد است (۴۲۹).');
 if(r.status!==200)throw new Error('خطای سرویس AI (کد '+r.status+').');
 const j=JSON.parse(r.body);
 return (j.choices&&j.choices[0]&&j.choices[0].message&&j.choices[0].message.content)||'';
}
function parseJSON(t){
 t=String(t).replace(/^```(?:json)?/i,'').replace(/```$/,'').trim();
 const a=t.indexOf('{'),b=t.lastIndexOf('}');
 if(a<0||b<a)throw new Error('پاسخ AI قابل خواندن نبود.');
 return JSON.parse(t.slice(a,b+1));
}
const CHECK_PROMPT=`You are a friendly English teacher for Persian (Farsi) speakers. The user wrote an English text. Find the real mistakes only. Return ONLY valid JSON, no markdown, with this shape:
{"corrected":"the full corrected text",
"grammar":[{"wrong":"exact wrong phrase from the text","right":"corrected phrase","title":"short Persian name of the grammar point","rule":"clear Persian explanation of the correct grammar rule (2-4 sentences)","structure":"the sentence pattern, e.g. Subject + have/has + V3","examples":[{"en":"example sentence","fa":"Persian translation"},{"en":"...","fa":"..."}]}],
"vocab":[{"wrong":"exact wrong word or phrase","right":["better option 1","option 2"],"kind":"spelling or word_choice","note":"short Persian explanation"}]}
Grammar = tenses, agreement, articles, prepositions, word order, punctuation, capitalization. Vocab = misspelled words, wrong word choice, unnatural collocations. Give 2 examples per grammar item. If there are no mistakes use empty arrays. Write all explanations in Persian.`;
async function checkAI(s,text){
 const out=await aiChat(s,[{role:'system',content:CHECK_PROMPT},{role:'user',content:text}]);
 const j=parseJSON(out);
 const norm=a=>Array.isArray(a)?a:[];
 const grammar=norm(j.grammar).map(g=>({wrong:String(g.wrong||''),right:String(g.right||''),title:String(g.title||'گرامر'),rule:String(g.rule||''),structure:String(g.structure||''),examples:norm(g.examples).map(e=>({en:String(e.en||''),fa:String(e.fa||'')})),note:'',ctx:sentenceAround(text,Math.max(0,text.indexOf(g.wrong)))}));
 const vocab=norm(j.vocab).map(v=>({wrong:String(v.wrong||''),right:norm(Array.isArray(v.right)?v.right:[v.right]).map(String),kind:v.kind==='spelling'?'spelling':'word_choice',note:String(v.note||''),ctx:sentenceAround(text,Math.max(0,text.indexOf(v.wrong)))}));
 return {engine:'ai',grammar,vocab,corrected:String(j.corrected||'')};
}
async function aiWordInfo(s,words){
 const out=await aiChat(s,[{role:'system',content:'For each English word give Persian meaning, part of speech and one short example. Return ONLY JSON: {"word":{"fa":"معنی فارسی","pos":"noun/verb/...","ex":"example sentence","exfa":"ترجمهٔ مثال"}}'},{role:'user',content:words.join(', ')}]);
 return parseJSON(out);
}
async function aiSentences(s,words){
 const out=await aiChat(s,[{role:'system',content:'For each English word write 5 different natural sentences of varied structure (statement, question, negative, past, future) using the word, at an easy-intermediate level, with Persian translations. Return ONLY JSON: {"word":[{"en":"...","fa":"..."}]}'},{role:'user',content:words.join(', ')}]);
 return parseJSON(out);
}
async function myMemory(word){
 const r=await http('https://api.mymemory.translated.net/get?langpair=en%7Cfa&q='+encodeURIComponent(word),{timeout:15000});
 if(r.status!==200)throw new Error('mm');
 const t=(JSON.parse(r.body).responseData||{}).translatedText||'';
 if(!t||/MYMEMORY|QUERY LENGTH/i.test(t))throw new Error('mm');
 return t;
}

// ---------- word statistics
function lemma(w){
 if(!DICT)return w;
 if(w.endsWith('ies')&&inDict(w.slice(0,-3)+'y'))return w.slice(0,-3)+'y';
 if(w.endsWith('es')&&w.length>4&&inDict(w.slice(0,-2))&&!inDict(w))return w.slice(0,-2);
 if(w.endsWith('s')&&!w.endsWith('ss')&&w.length>3&&inDict(w.slice(0,-1))&&!['was','has','his','this','does','yes','its'].includes(w))return w.slice(0,-1);
 return w;
}
function countWords(texts,showStop){
 const m=new Map();
 for(const t of texts)for(const k of tokenize(t)){
  let w=flat(k.l);if(k.l.includes("'")){w=k.l.split("'")[0];if(!w)continue}
  if(w.length<2||(!showStop&&STOP.has(w)))continue;
  w=lemma(w);
  if(!showStop&&STOP.has(w))continue;
  m.set(w,(m.get(w)||0)+1);
 }
 return [...m.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
}
function concordance(texts,word,limit=10){
 const out=[],re=new RegExp('\\b'+word.replace(/[^a-z]/gi,'')+'(?:s|es|ed|ing|d)?\\b','i');
 for(const t of texts)for(const s of t.split(/(?<=[.!?])\s+|\n+/)){if(re.test(s)&&s.length<240&&!out.includes(s.trim()))out.push(s.trim());if(out.length>=limit)return out}
 return out;
}

// ---------- pen-sketch pictures
function boxBlur(src,w,h,r){
 const tmp=new Float32Array(w*h),out=new Float32Array(w*h);
 for(let y=0;y<h;y++){let s=0;for(let x=-r;x<=r;x++)s+=src[y*w+Math.min(w-1,Math.max(0,x))];for(let x=0;x<w;x++){tmp[y*w+x]=s/(2*r+1);s+=src[y*w+Math.min(w-1,x+r+1)]-src[y*w+Math.max(0,x-r)]}}
 for(let x=0;x<w;x++){let s=0;for(let y=-r;y<=r;y++)s+=tmp[Math.min(h-1,Math.max(0,y))*w+x];for(let y=0;y<h;y++){out[y*w+x]=s/(2*r+1);s+=tmp[Math.min(h-1,y+r+1)*w+x]-tmp[Math.max(0,y-r)*w+x]}}
 return out;
}
function sketch(dataUrl,size=260){
 return new Promise((res,rej)=>{
  const img=new Image();
  img.onload=()=>{
   try{
    const k=Math.min(1,size/Math.max(img.width,img.height)),w=Math.max(8,Math.round(img.width*k)),h=Math.max(8,Math.round(img.height*k));
    const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');
    x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(img,0,0,w,h);
    const d=x.getImageData(0,0,w,h),g=new Float32Array(w*h),inv=new Float32Array(w*h);
    for(let i=0;i<w*h;i++){const v=0.299*d.data[i*4]+0.587*d.data[i*4+1]+0.114*d.data[i*4+2];g[i]=v;inv[i]=255-v}
    const bl=boxBlur(boxBlur(inv,w,h,3),w,h,3);
    for(let i=0;i<w*h;i++){
     let v=bl[i]>=255?255:Math.min(255,g[i]*255/(255-bl[i]+1));
     v=Math.max(0,Math.min(1,(v-120)/110));
     d.data[i*4]=Math.round(34*(1-v)+255*v);d.data[i*4+1]=Math.round(44*(1-v)+253*v);d.data[i*4+2]=Math.round(110*(1-v)+246*v);d.data[i*4+3]=255;
    }
    x.putImageData(d,0,0);res(c.toDataURL('image/jpeg',0.7));
   }catch(e){rej(e)}
  };
  img.onerror=()=>rej(new Error('img'));
  img.src=dataUrl;
 });
}
async function findImageUrl(word){
 try{
  const r=await http('https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrsearch='+encodeURIComponent(word)+'&gsrlimit=6&prop=pageimages&piprop=thumbnail&pithumbsize=500&pilimit=6',{timeout:15000});
  if(r.status===200){
   const pages=Object.values((JSON.parse(r.body).query||{}).pages||{}).filter(p=>p.thumbnail).sort((a,b)=>a.index-b.index);
   const exact=pages.find(p=>p.title.toLowerCase()===word.toLowerCase())||pages[0];
   if(exact)return {url:exact.thumbnail.source,credit:'Wikipedia: '+exact.title};
  }
 }catch{}
 try{
  const r=await http('https://api.openverse.org/v1/images/?page_size=5&category=illustration&q='+encodeURIComponent(word),{timeout:15000});
  if(r.status===200){const x=(JSON.parse(r.body).results||[])[0];if(x&&(x.thumbnail||x.url))return {url:x.thumbnail||x.url,credit:'Openverse: '+(x.creator||x.title||'')}}
 }catch{}
 return null;
}
async function wordPicture(word){
 const f=await findImageUrl(word);
 if(!f)return null;
 const d=await imageData(f.url);
 return {data:await sketch(d.body),credit:f.credit};
}
