// PROTOTYPE. Frames, routing by URL parameter, and the switcher bar.
const NAMES={A:'Editorial',B:'Organic',C:'Fluid'},$=q=>document.querySelector(q),Q=new URLSearchParams(location.search);
for(const k of['variant','device','theme','screen','lib','medium','cover','type','density'])if(Q.get(k))S[k]=Q.get(k);if(Q.get('play'))S.place[LIB[Q.get('play')].k]=Q.get('play'),S.medium=LIB[Q.get('play')].k;if(Q.get('paused'))S.playing=false;
let shape='';if(innerWidth<700)document.body.classList.add('min');
const colourId=scr=>S.variant==='C'&&(scr==='home'||(S.device==='tv'&&scr==='library'))&&S.focus?S.focus:cur();
function render(){const scr=S.device==='phone'?['home','library','player']:[S.screen],key=S.variant+S.device+scr;
  if(key!==shape){$('#stage').innerHTML=scr.map(s=>`<div class="wrap"><div class="frame ${S.device} v${S.variant}" data-s="${s}"><div class="amb"></div><div class="view"></div></div></div>`).join('');shape=key;S.focus=null;size()}
  document.querySelectorAll('.frame').forEach(f=>{const s=f.dataset.s,old=f.querySelector('.scroll')?.scrollTop||0;f.className=`frame ${S.device} v${S.variant} ${S.theme} ${S.playing?'on':'off'} s-${s} m-${S.medium} cv-${S.cover} ty-${S.type} dn-${S.density}`;paint(f);f.querySelector('.view').innerHTML=V[S.variant][s](S.device);const n=f.querySelector('.scroll');if(n)n.scrollTop=old;V[S.variant].after?.(f,s)});
  bar();url()}
function paint(f){const id=colourId(f.dataset.s);f.style.cssText=vars(pal(S.variant,id));if(S.variant==='C')V.C.ambient(f,id)}
function url(){try{const u=new URLSearchParams({variant:S.variant,device:S.device,theme:S.theme,screen:S.screen,lib:S.lib,play:cur(),cover:S.cover,type:S.type,density:S.density});history.replaceState(0,'','?'+u)}catch{}}
function size(){const w=innerWidth,h=innerHeight,[W,H]={phone:[1226,844],desktop:[1280,800],tv:[1920,1080]}[S.device];const z=S.device==='phone'?(w<700?Math.min(1,(w-32)/390):Math.min(1.1,Math.max(.8,(w-48)/W))):Math.min((w-(w<700?20:48))/W,Math.max(.3,(h-130)/H));$('#stage').style.setProperty('--z',z)}
addEventListener('resize',size);
function bar(){const p=pal(S.variant,colourId(S.device==='phone'?'player':S.screen)),r=RAW[art(cur())],ck=S.variant==='A'?contrast(p.ink,p.paper):S.variant==='B'?Math.min(contrast(p.tink,p.tile),contrast(p.tink,p.fill)):contrast(p.ink,p.field),b=(k,v,l)=>`<button data-set="${k}:${v}" aria-pressed="${S[k]===v}">${l}</button>`;
  $('#bar').innerHTML=`<span><button data-step="-1" aria-label="Previous direction">◀</button><b class="nm">${S.variant}: ${NAMES[S.variant]}</b><button data-step="1" aria-label="Next direction">▶</button><button data-min aria-label="Show or hide the options">☰</button></span>
  <span>${b('device','phone','Phone')+b('device','desktop','Desktop')+b('device','tv','TV')}</span>${S.device==='phone'?'':`<span>${b('screen','home','Home')+b('screen','library','Library')+b('screen','player','Player')}</span>`}
  <span>${b('theme','light','Light')+b('theme','dark','Dark')}</span><span>${b('medium','album','Track')+b('medium','book','Book')+b('medium','episode','Episode')}</span>
  ${S.variant==='C'?`<span>Cover ${b('cover','whole','Whole')+b('cover','fade','Fading')}</span><span>Type ${b('type','regular','Regular')+b('type','light','Light')}</span><span>Library ${b('density','airy','Airy')+b('density','compact','Compact')}</span>`:''}
  <span title="Colours found in the cover, then the lowest text contrast they produced">${r.cl.slice(0,5).map(c=>`<i style="background:${hex(c.L,c.C,c.h)}"></i>`).join('')}<small>${r.grey?'grey cover, ':''}text contrast ${ck.toFixed(1)}</small></span>`}
const step=n=>{S.variant='ABC'[('ABC'.indexOf(S.variant)+n+3)%3];render()};
document.addEventListener('click',e=>{const q=a=>e.target.closest(`[data-${a}]`)?.dataset[a];let v;
  if(q('min')!==undefined)return document.body.classList.toggle('min');if(v=q('step'))return step(+v);if(v=q('set')){const[k,x]=v.split(':');S[k]=x;S.focus=null;return render()}
  if(q('toggle')!==undefined){S.playing=!S.playing;return render()}
  if(v=q('play')){const k=LIB[v].k;S.place[k]=v;S.medium=k;S.playing=true;S.focus=null;return render()}
  if(v=q('lib')){S.lib=v;return render()}
  if(v=q('go')){if(S.device==='phone')$(`[data-s=${v}]`)?.scrollIntoView({behavior:'smooth',inline:'center',block:'nearest'});else{S.screen=v;render()}}});
function focusOn(el){if(el.classList.contains('foc'))return;const id=S.focus=el.dataset.f,f=$('.frame');f.querySelectorAll('[data-f]').forEach(b=>b.classList.toggle('foc',b===el));paint(f);V[S.variant].focus?.(f,id)}
document.addEventListener('mouseover',e=>{const t=e.target.closest('.tv [data-f]');if(t)focusOn(t)});
document.addEventListener('keydown',e=>{if(/INPUT|TEXTAREA/.test(e.target.tagName))return;if('123'.includes(e.key)){S.variant='ABC'[e.key-1];return render()}const n={ArrowLeft:-1,ArrowRight:1}[e.key];if(!n)return;e.preventDefault();
  const L=[...document.querySelectorAll('.tv [data-f]')];if(!L.length)return step(n);const i=L.findIndex(x=>x.classList.contains('foc')),t=L[Math.min(L.length-1,Math.max(0,i+n))];focusOn(t);t.scrollIntoView({behavior:'smooth',inline:'center',block:'nearest'})});
setInterval(()=>{if(!S.playing)return;const i=LIB[cur()],a=i.ch||i.tr;if(a)a[3]=(a[3]+1)%a[4];else i.pos=(i.pos+1)%i.len;const v=view(cur());document.querySelectorAll('[data-pos]').forEach(e=>e.textContent=mmss(v.pos));document.querySelectorAll('[data-rem]').forEach(e=>e.textContent='−'+mmss(v.len-v.pos));document.querySelectorAll('[data-now]').forEach(e=>e.style.setProperty('--q',v.pos/v.len))},1000);
Promise.all(Object.entries(ART).map(([id,u])=>new Promise(r=>{const m=new Image;m.onload=()=>{extract(id,m);r()};m.src=u}))).then(render);
