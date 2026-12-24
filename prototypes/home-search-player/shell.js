// PROTOTYPE. Frames, routing by URL parameter, and the switcher bar.
const $=q=>document.querySelector(q),KEYS=['variant','device','theme','screen','lib','q'];{const Q=new URLSearchParams(location.search);for(const k of KEYS)if(Q.get(k))S[k]=Q.get(k);if(Q.get('play'))play(Q.get('play'));if(Q.get('do'))M[Q.get('do')]();if(Q.get('sheet'))S.sheet='list'}
const real=innerWidth<700;if(!new URLSearchParams(location.search).get('variant'))S.variant='D';if(real)document.body.classList.add('min','real');
const colourId=f=>(f.dataset.v==='B'&&(S.screen==='home'||S.screen==='player')&&V.B.look())||(S.ended&&offers()[0]?.id)||cur()||'garden';
let shape='',was='';
function render(){const vs=S.device==='compare'?['A','B','C']:[S.variant],d=S.device==='desktop'?'desktop':'phone',key=S.device+vs;
  if(key!==shape){$('#stage').innerHTML=vs.map(v=>`<div class="wrap">${vs.length>1?`<p>${v}: ${V[v].name}</p>`:''}<div class="frame" data-v="${v}"><div class="amb"></div><div class="view"></div></div></div>`).join('');shape=key;was='';size()}
  const scr=S.screen+(S.screen==='library'?S.lib:'')+(S.medium||'')+cur()+S.ended+S.device,first=scr!==was;was=scr;
  document.querySelectorAll('.frame').forEach(f=>{const v=f.dataset.v,keep=['.scroll','.c-ls','.sheet'].map(q=>[q,f.querySelector(q)?.scrollTop||0]),st=S.screen+S.lib+S.page,same=f.dataset.st===st;f.dataset.st=st;f.className=`frame ${d} ${v==='D'?'vA vD':'v'+v} ${S.theme} ${S.playing?'on':'off'} s-${S.screen}`;paint(f);f.querySelector('.view').innerHTML=V[v][S.screen](d);if(same)keep.forEach(([q,t])=>{const n=f.querySelector(q);if(n)n.scrollTop=t});V[v].after?.(f,first)});draw();bar();url()}
function paint(f){const id=colourId(f),dark=S.theme==='dark';f.style.cssText=vars(pal(id,dark));const a=f.querySelector('.amb'),key=id+S.theme;if(a.dataset.id===key)return;a.dataset.id=key;const i=new Image;i.src=RAW[art(id)][dark?'night':'light'].img;if(!a.firstChild)i.className='in';a.append(i);requestAnimationFrame(()=>requestAnimationFrame(()=>i.classList.add('in')));setTimeout(()=>{while(a.children.length>1&&a.lastChild===i)a.firstChild.remove()},1300)}
function url(){try{const u=new URLSearchParams;KEYS.forEach(k=>S[k]&&u.set(k,S[k]));if(cur())u.set('play',cur());history.replaceState(0,'','?'+u)}catch{}}
function size(){const w=innerWidth,h=innerHeight,root=$('#stage').style;if(real){const z=w/390;root.setProperty('--z',z);document.querySelectorAll('.phone,.frame').forEach(f=>f.style.height=h/z+'px');return}const n=S.device==='compare'?3:1,desk=S.device==='desktop';root.setProperty('--z',desk?Math.min((w-40)/1280,Math.max(.5,(h-160)/800)):Math.min((w-40-28*(n-1))/(390*n),1.1,Math.max(.72,(h-(n>1?185:160))/844)))}
addEventListener('resize',size);
function bar(){const b=(k,v,l)=>`<button data-set="${k}:${v}" aria-pressed="${S[k]===v}">${l}</button>`,nm=id=>id?LIB[id].t:'nothing';
  $('#bar').innerHTML=`<span><button data-step="-1" aria-label="Previous take">◀</button><b class="nm">${S.device==='compare'?'A, B and C':S.variant+': '+V[S.variant].name}</b><button data-step="1" aria-label="Next take">▶</button><button data-min aria-label="Show or hide the options">☰</button></span>
  <span>${b('device','phone','Phone')+b('device','compare','Side by side')+b('device','desktop','Browser')}</span><span>${b('screen','home','Home')+b('screen','library','Library')+b('screen','search','Search')+b('screen','player','Player')}</span>
  <span>${[['album','Music'],['book','Book'],['episode','Episode']].map(([m,l])=>`<button data-med="${m}" aria-pressed="${S.medium===m}">${l}</button>`).join('')}</span><span>${b('theme','light','Light')+b('theme','dark','Dark')}</span>
  <span>Make it happen: <button data-do="end">It ends</button><button data-do="jump">Listened on another device</button><button data-do="empty">First day</button>${S.variant==='D'?'<button data-do="nav">Only Navidrome</button><button data-do="abs">Only Audiobookshelf</button>':''}<button data-do="reset">Start over</button></span>
  <small>${S.ended?'Ended':S.playing?'Playing':'Paused'}: ${nm(cur())}. Parked: ${parkedIds().map(nm).join(', ')||'nothing'}. Up Next: ${S.upNext.length}. Recent Queues: ${S.recent.length}</small>`}
const tidy=()=>{if(S.variant!=='D'){if(S.screen==='page')S.screen='library';if(S.only)M.reset();if(S.sheet==='more')S.sheet=null}};
const step=n=>{if(S.device==='compare')S.device='phone';S.variant='ABCD'[('ABCD'.indexOf(S.variant)+n+4)%4];S.look=null;tidy();render()};
document.addEventListener('click',e=>{const t=e.target,q=a=>t.closest(`[data-${a}]`)?.dataset[a.replace(/-./g,m=>m[1].toUpperCase())],has=a=>t.closest(`[data-${a}]`);let v;
  if(has('min'))return document.body.classList.toggle('min');if(v=q('step'))return step(+v);if(v=q('set')){const[k,x]=v.split(':');S[k]=x;if(k==='device'&&x==='compare'){S.variant='A';tidy()}if(k==='device'&&x!=='compare'&&S.device==='compare')S.variant='D';S.look=null;S.sheet=null;if(k==='screen'&&x==='search'&&!S.q&&S.device==='compare')S.q='night';return render()}
  if(v=q('open')){S.stack.push({screen:S.screen,page:S.page});S.page=v;S.screen='page';S.sheet=null;return render()}if(has('back')){const b=S.stack.pop()||{screen:'home'};S.screen=b.screen;S.page=b.page;S.sheet=null;return render()}
  if(v=q('view')){S.viewOf[S.lib]=+v;return render()}if(has('dl')){S.dl=!S.dl;return render()}if(has('side')){S.side=false;return render()}
  if(v=q('do')){if(v==='reset'||(v==='end'&&!cur()))M.reset();if(v!=='reset')M[v]();return render()}
  if(v=q('med')){if(!S.place[v])M.reset();play(S.place[v]);return render()}
  if(has('answer')){answer();return render()}if(has('hush')){S.notice=null;return render()}
  if(v=q('dismiss')){dismiss(v);return render()}if(v=q('queue')){S.upNext=S.upNext.includes(v)?S.upNext.filter(x=>x!==v):[...S.upNext,v];return render()}if(v=q('unq')){S.upNext=S.upNext.filter(x=>x!==v);return render()}
  if(v=q('restore')){restore(+v);return render()}
  if(v=q('n')){const i=LIB[cur()];if(i.k==='album')setTrack(cur(),+v);else{const c=chapters(cur()).find(c=>c[0]==v);const was=i.ch;i.ch=[+v,i.ch[1],c[1],0,i.ch[4]];S.notice=S.variant==='D'&&was[0]!==+v?{ty:'jump',t:`Jumped to Chapter ${v}`,b:`Back to Chapter ${was[0]}`,ch:was,id:cur()}:null}S.playing=true;if(i.k==='album')S.notice=null;return render()}
  if(v=q('track')){const i=LIB[cur()],n=i.tr[0]+ +v;if(n>i.tr[1])M.end();else setTrack(cur(),Math.max(1,n));return render()}
  if(v=q('skip')){const i=LIB[cur()],f=i.ch;if(f)f[3]=Math.max(0,Math.min(f[4],f[3]+ +v));else i.pos=Math.max(0,Math.min(i.len,i.pos+ +v));return render()}
  if(has('toggle')){S.playing=!S.playing;return render()}if(has('sheet')){if(S.variant==='D'&&S.device==='desktop'&&S.screen!=='player'&&q('sheet')==='list'){S.side=!S.side;return render()}S.sheet=q('sheet')||null;return render()}
  if(v=q('play')){play(v,+q('tn')||0);return render()}
  if(v=q('golib')){S.lib=v;S.screen='library';return render()}if(v=q('lib')){S.lib=v;return render()}if(v=q('filter')){S.filter=v;return render()}
  if(has('say')){S.q=q('say');return render()}if(v=q('go')){if(v==='player')S.stack.push({screen:S.screen,page:S.page});else S.stack=[];S.screen=v;S.sheet=null;S.look=null;if(v==='search')S.q='';render();if(v==='search'&&!real)$('[data-q]')?.focus();return}});
document.addEventListener('input',e=>{if(!e.target.matches('[data-q]'))return;S.q=e.target.value;document.querySelectorAll('.frame').forEach(f=>{const r=f.querySelector('.res');if(r)r.innerHTML=V[f.dataset.v].results();const i=f.querySelector('[data-q]');if(i&&i!==e.target)i.value=S.q});draw();url()});
document.addEventListener('keydown',e=>{if(/INPUT|TEXTAREA/.test(e.target.tagName))return;if('1234'.includes(e.key)){S.variant='ABCD'[e.key-1];S.look=null;tidy();return render()}const n={ArrowLeft:-1,ArrowRight:1}[e.key];if(n){e.preventDefault();step(n)}});
// Undo lasts 10 seconds; the way back after a jump lasts until a minute has been listened to.
setInterval(()=>{const n=S.notice;if(n){n.age=(n.age||0)+(n.ty==='jump'?+S.playing:1);if(n.age>(n.ty==='jump'?60:10)){S.notice=null;render()}}},1000);
setInterval(()=>{const id=cur();if(!S.playing||!id)return;const i=LIB[id],a=i.ch||i.tr;if(a)a[3]=Math.min(a[4],a[3]+1);else i.pos=Math.min(i.len,i.pos+1);const v=view(id);document.querySelectorAll('[data-pos]').forEach(e=>e.textContent=mmss(v.pos));document.querySelectorAll('[data-rem]').forEach(e=>e.textContent='−'+mmss(v.len-v.pos))},1000);
Promise.all(Object.entries(ART).map(([id,u])=>new Promise(r=>{const m=new Image;m.onload=()=>{extract(id,m);r()};m.src=u}))).then(render);
