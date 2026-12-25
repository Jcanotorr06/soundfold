// PROTOTYPE. What each press does, screens and Back, the frame, and the switcher below it.
const KEYS=['variant','screen','lib','theme','q'],Q=new URLSearchParams(location.search);
const snap=()=>({screen:S.screen,page:S.page,lib:S.lib,kb:S.kb,fk:S.fk,mem:{...mem},sc:Object.fromEntries($$('.view [data-sid],.view .sr').map(e=>[e.dataset.sid||e.dataset.g,[e.scrollLeft,e.scrollTop]]))});
let homeSnap=null,back2=null;
function go(o,root){if(S.screen==='home')homeSnap=snap();if(root)S.stack=o.screen==='home'?[]:[homeSnap||{screen:'home',mem:{}}];else S.stack.push(snap());Object.assign(S,{menu:null,panel:false,ime:false,fk:null,kb:true},o);mem={};render()}
const toPlayer=()=>{if(S.variant==='C')return go({screen:'home'},1);if(S.screen==='player'){S.fk=null;S.panel=false;return render()}go({screen:'player'})};
function back(){if(S.left)return;if(S.menu){S.menu=null;return render()}if(S.panel){S.panel=false;return render()}if(S.ime){S.ime=false;return render()}if(S.screen==='search'&&S.variant==='A'&&S.kb){S.kb=false;S.fk=S.q?'res/h0':'try/say:'+TRY[0];return render()}
  const p=S.stack.pop();if(p){Object.assign(S,{screen:p.screen,page:p.page,lib:p.lib||S.lib,kb:p.kb??true,fk:p.fk});mem={...p.mem};back2=p.sc;return render()}
  if(S.screen!=='home')return go({screen:'home'},1);
  const first=$('.view [data-first]')||$('.view .f'),top=$('.view .sc');if(S.screen==='home'&&focused()!==first&&(top?.scrollTop>5||grp(focused())!==grp(first)))return setFocus(first);S.left=true;render()}
function seek(d){const i=LIB[cur()],f=i.ch||i.tr,n=d*(i.k==='album'?10:30);if(f)f[3]=Math.max(0,Math.min(f[4],f[3]+n));else i.pos=Math.max(0,Math.min(i.len,i.pos+n));render()}
const isA=()=>'AD'.includes(S.variant),shut=()=>{S.menu=null},ACT={
  go:k=>k==='player'?toPlayer():go({screen:k},1),lib:k=>{if(S.screen==='library'){S.lib=k;S.fk=isA()?'libs/lib:'+k:null;if(!isA())mem={};return render()}go({screen:'library',lib:k},1)},view:(m,i)=>{S.viewOf[m]=+i;render()},
  open:(ty,id)=>{shut();S.panel=false;go({screen:'page',page:ty+':'+id})},play:id=>{shut();if(id!==cur()||S.ended)play(id);else S.playing=true;toPlayer()},restore:n=>{restore(+n);toPlayer()},
  track:(id,n)=>{if(id===cur()&&!S.ended){setTrack(id,+n);S.playing=true}else play(id,+n);S.panel=false;toPlayer()},
  chap:n=>{const i=LIB[cur()],w=i.ch,c=chapters(cur()).find(c=>c[0]==n)||[+n,'The Quarter-Deck'];i.ch=[+n,w[1],c[1],0,w[4]];if(w[0]!==+n)S.notice={ty:'jump',t:`Jumped to Chapter ${n}`,b:`Back to Chapter ${w[0]}`,ch:w,id:cur()};S.playing=true;S.panel=false;S.fk='ctl/toggle';render()},
  pchap:(id,n)=>{if(id!==cur()||S.ended)play(id);ACT.chap(n);toPlayer()},toggle:()=>{if(cur()&&!S.ended)S.playing=!S.playing;render()},step:n=>{const i=LIB[cur()],t=i.tr[0]+ +n;t>i.tr[1]?M.end():setTrack(cur(),Math.max(1,t));render()},
  skip:n=>{const i=LIB[cur()],f=i.ch;if(f)f[3]=Math.max(0,Math.min(f[4],f[3]+ +n));else i.pos=Math.max(0,Math.min(i.len,i.pos+ +n));render()},seek:()=>ACT.toggle(),panel:()=>{S.panel=true;S.ofk=null;render()},
  menu:(...a)=>{S.menu=a.join(':');S.ofk=null;render()},dismiss:k=>{shut();dismiss(k);S.fk=null;render()},up:id=>{shut();S.upNext=S.upNext.includes(id)?S.upNext.filter(x=>x!==id):[...S.upNext,id];render()},unup:id=>{shut();S.upNext=S.upNext.filter(x=>x!==id);render()},
  setspeed:(k,x)=>{S.speed[k]=x;shut();render()},settimer:x=>{S.timer=x||null;shut();render()},close:()=>{shut();render()},fav:()=>{S.fav=!S.fav;render()},fetch:n=>{S.fetched.push(+n);render()},answer:()=>{answer();S.fk=null;render()},
  key:c=>{if(S.variant!=='A'&&!S.ime&&!leads().includes(c))return;S.q+=c;render()},del:()=>{S.q=S.q.slice(0,-1);render()},say:q=>{S.q=q||'';if(q&&S.variant==='A'){S.kb=false;S.fk='res/h0'}else if(q)S.fk='res/h0';render()},mic:()=>{if(S.ime){S.ime=false;S.q='small hours';S.fk='res/h0';return render()}ACT.say('small hours')},ime:()=>{S.ime=true;S.ofk=null;render()},kb:()=>{S.kb=true;render()},kbdone:()=>back(),
  az:c=>{const g=byKey('grid/'+mem.grid);if(g)setFocus(g)},none:()=>{}};
const act=a=>{const[c,...x]=a.split(':');ACT[c]?.(...x)};
// Tabs and letters act as soon as they have focus; the stage in take B follows it too.
let quietRender=false;
function onFocus(el){if(V[S.variant].stage)V[S.variant].stage(el);if(el.dataset.l)mem.az='az:'+el.dataset.l;const o=el.dataset.of;if(!o||quietRender)return;const[c,x,y]=o.split(':');
  if(c==='az'){const t=$(`.view [data-g=grid] [data-l="${x}"]`);if(t){mem.grid=t.dataset.k;const sc=t.closest('.sc');sc.scrollTo({top:sc.scrollTop+(t.getBoundingClientRect().top-sc.getBoundingClientRect().top)/Z-90,behavior:'smooth'})}return}
  if((c==='lib'&&S.lib!==x)||(c==='view'&&S.viewOf[x]!==+y))act(o)}
let lit='';function light(id){if(!id)return;const k=id+S.theme;if(k===lit)return;lit=k;clearTimeout(light.t);light.t=setTimeout(()=>{const dark=S.theme==='dark',a=$('.amb'),i=new Image;for(const[n,v]of Object.entries(pal(id,dark)))$('.frame').style.setProperty('--'+n,v);i.src=RAW[art(id)][dark?'night':'light'].img;a.append(i);requestAnimationFrame(()=>requestAnimationFrame(()=>i.classList.add('in')));setTimeout(()=>{while(a.children.length>1&&a.lastChild===i)a.firstChild.remove()},900)},a0()?140:0)}
const a0=()=>$('.amb').children.length;
let was='';
function render(){const v=V[S.variant],f=$('.frame'),vw=$('.view'),ov=$('.over');if(S.variant==='C'&&S.screen==='player')S.screen='home';const key=S.variant+S.screen+S.page+(S.screen==='library'?S.lib:''),same=key===was;was=key;
  f.className=`frame v${S.variant} ${S.variant==='D'?'vA':''} ${S.theme} ${S.playing?'on':'off'} s-${S.screen}`;const pos={};$$('[data-sid],.sr').forEach(e=>pos[e.dataset.sid||e.dataset.g]=[e.scrollLeft,e.scrollTop]);
  vw.innerHTML=S.screen==='page'?page():v[S.screen]();const o=S.left?`<div class="left"><p>Android TV's own home screen.${S.playing&&cur()?` ${view(cur()).title} carries on playing.`:''}</p>${G('left',F('comeback','Open Soundfold',{l:'Open Soundfold',c:'pill'}))}</div>`:S.idle&&cur()&&!S.ended?`<div class="calm">${pic(cur(),LIB[cur()].r>1?330:290)}<div><h1 style="font-size:${fs(view(cur()).title,440,58,30)}px">${view(cur()).title}</h1><p>${view(cur()).sub}</p>${line(cur(),440,80)}</div></div>`:S.menu?menu():v.over?.()||'';
  const fresh=!ov.innerHTML;ov.innerHTML=o;ov.classList.toggle('in',fresh&&!!o);vw.inert=!!o;f.classList.toggle('calmed',!!(S.idle&&o));
  const src=back2||(same?pos:{});$$('[data-sid],.sr').forEach(e=>{const p=src[e.dataset.sid||e.dataset.g]||(e.closest('.over')&&pos[e.dataset.sid||e.dataset.g]);if(p){e.scrollLeft=p[0];e.scrollTop=p[1]}});
  quietRender=true;const r=layer(),inOver=r===ov;let t=byKey(inOver?S.ofk:S.fk,r)||(same||back2?regain(inOver?S.ofk:S.fk,r):null)||r.querySelector('[data-first]')||(g=>g&&enter(g))($$('[data-g]',r).find(g=>g.querySelector('.f')&&!/nav|rail|words/.test(g.dataset.g)))||r.querySelector('.f');
  if(inOver){const bg=byKey(S.fk,vw);if(bg){bg.classList.add('fo');if(V[S.variant].stage)V[S.variant].stage(bg)}}if(t)setFocus(t,true);if(!a0()||!t?.dataset.c&&!inOver&&(!same||S.screen==='player'))light(t?.dataset.c||(S.screen==='page'&&pageId())||(S.ended&&offers()[0]?.id)||cur()||'garden');quietRender=false;back2=null;draw();bar();url()}
const pageId=()=>{const[t,x]=S.page.split(':');return t==='list'?LISTS[x].c[0]:x};
// The focused thing is gone (put away, removed): stay in the same group.
const regain=(k,r)=>{if(!k)return;const g=$$('[data-g]',r).find(g=>g.dataset.g===k.split('/')[0]);return g&&(g.querySelector('[data-first]')||g.querySelector('.f'))};
ACT.comeback=()=>{S.left=false;render()};
function url(){try{const u=new URLSearchParams;KEYS.forEach(k=>S[k]&&u.set(k,S[k]));history.replaceState(0,'','?'+u)}catch{}}
function size(){Z=Math.min((innerWidth-24)/960,(innerHeight-($('#bar').offsetHeight||120)-24)/540);if(document.body.classList.contains('full'))Z=Math.min(innerWidth/960,innerHeight/540);$('#stage').style.cssText=`width:${960*Z}px;height:${540*Z}px`;$('.frame').style.transform=`scale(${Z})`}
addEventListener('resize',size);
function press(k){if(S.idle){S.idle=false;render();if(k!=='play')return}if(k==='ok'){const e=focused();if(e)act(e.dataset.a)}else if(k==='hold'){const m=focused()?.dataset.m;if(m){S.menu=m.replace(/^(open|play|track|queue|restore):/,'').replace(/^(\w+):(\w+)$/,(x,a,b)=>LIB[a]?`${LIB[a].k}:${a}`:x);if(LIB[S.menu])S.menu=LIB[S.menu].k+':'+S.menu;if(/^list:/.test(S.menu))S.menu='album:'+LISTS[S.menu.slice(5)].c[0];S.ofk=null;render()}}else if(k==='back')back();else if(k==='play'){ACT.toggle()}else move(k)}
function bar(){const b=(k,v,l)=>`<button data-set="${k}:${v}" aria-pressed="${S[k]===v}">${l}</button>`;
  $('#bar').innerHTML=`<span><button data-var="-1" aria-label="Previous take">◀</button><b>${S.variant}: ${V[S.variant].name}</b><button data-var="1" aria-label="Next take">▶</button></span><span>${b('theme','dark','Dark')+b('theme','light','Light')}</span>
  <span>Playing: ${[['album','Music'],['book','Book'],['episode','Episode']].map(([m,l])=>`<button data-med="${m}" aria-pressed="${S.medium===m}">${l}</button>`).join('')}</span>
  <span>Make it happen: ${[['end','It ends'],['jump','Moved on elsewhere'],['idle','Remote put down'],['empty','First day'],['nav','Only Navidrome'],['abs','Only Audiobookshelf'],['admin','Admin'],['reset','Start over']].map(([k,l])=>`<button data-do="${k}" ${k==='admin'?`aria-pressed="${S.admin}"`:''}>${l}</button>`).join('')}</span>
  <span class="rem">${[['l','◀'],['u','▲'],['d','▼'],['r','▶'],['ok','OK'],['hold','Hold OK'],['back','Back'],['play','⏯']].map(([k,l])=>`<button data-press="${k}">${l}</button>`).join('')}</span>
  <small>Remote: arrows, Enter for OK, hold Enter for the menu, Backspace for Back, Space for ⏯. 1 to 4 switch take. F fills the window.</small>`}
const reset=()=>{Object.assign(S,{stack:[],screen:'home',fk:null,menu:null,panel:false,ime:false,idle:false,left:false});mem={};homeSnap=null;was=''};
function pickVar(v){S.variant=v;reset();render()}
const DO={end:()=>{M.end();if(S.screen!=='player'&&S.screen!=='home')S.screen='home';S.fk=null;was=''},jump:()=>{M.jump();S.fk=null},idle:()=>{S.idle=true},empty:()=>{M.empty();for(const i of Object.values(LIB)){if(i.k==='book')i.p=0;if(i.pos)i.pos=0}reset()},nav:()=>{M.reset();reset();Object.assign(S,{only:'music',medium:'album',parked:[],upNext:[],place:{album:'bridge'},lib:'album'})},abs:()=>{M.reset();reset();Object.assign(S,{only:'books',medium:'book',parked:['episode'],recent:[],place:{book:'moby',episode:'baker'},lib:'book'})},admin:()=>{S.admin=!S.admin;if(S.admin)go({screen:'page',page:'show:baker'})},reset:()=>{M.reset();S.only=null;S.fetched=[];S.timer=null;S.q='';reset()}};
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;b.blur();if(d.press)return press(d.press);if(d.var)return pickVar('ABCD'[('ABCD'.indexOf(S.variant)+ +d.var+4)%4]);if(d.set){const[k,v]=d.set.split(':');S[k]=v;lit='';return render()}if(d.do){DO[d.do]();return render()}
  if(d.med){if(!S.place[d.med]||S.only)DO.reset();play(S.place[d.med]);S.fk=null;return render()}if(b.classList.contains('f')){setFocus(b);act(d.a)}});
let hold=0,held=false;const MAP={ArrowLeft:'l',ArrowRight:'r',ArrowUp:'u',ArrowDown:'d',Backspace:'back',Escape:'back',' ':'play',MediaPlayPause:'play'};
document.addEventListener('keydown',e=>{if(e.ctrlKey||e.metaKey||e.altKey)return;if(e.key==='Enter'){e.preventDefault();if(e.repeat)return;held=false;hold=setTimeout(()=>{held=true;press('hold')},550);return}
  const k=MAP[e.key];if(k){e.preventDefault();return press(k)}if('1234'.includes(e.key))return pickVar('ABCD'[e.key-1]);if(S.screen==='search'&&/^[a-z]$/i.test(e.key))return ACT.key(e.key.toLowerCase());if(e.key==='f'){document.body.classList.toggle('full');size()}});
document.addEventListener('keyup',e=>{if(e.key==='Enter'){clearTimeout(hold);if(!held)press('ok')}});
// Undo lasts 10 seconds and the way back a minute of listening. Neither counts down while it has focus.
setInterval(()=>{const n=S.notice;if(n&&!focused()?.closest('.note')){n.age=(n.age||0)+(n.ty==='jump'?+S.playing:1);if(n.age>(n.ty==='jump'?60:10)){S.notice=null;render()}}
  const id=cur();if(!S.playing||!id)return;const i=LIB[id],a=i.ch||i.tr;if(a)a[3]=Math.min(a[4],a[3]+1);else i.pos=Math.min(i.len,i.pos+1);const v=view(id);$$('[data-pos]').forEach(e=>e.textContent=mmss(v.pos));$$('[data-rem]').forEach(e=>e.textContent='−'+mmss(v.len-v.pos))},1000);
S.variant='D';for(const k of KEYS)if(Q.get(k))S[k]=Q.get(k);if(Q.get('page'))S.page=Q.get('page');
Promise.all(Object.entries(ART).map(([id,u])=>new Promise(r=>{const m=new Image;m.onload=()=>{extract(id,m);r()};m.onerror=r;m.src=u}))).then(()=>{if(Q.get('play'))play(Q.get('play'));if(Q.get('do'))DO[Q.get('do')]();bar();size();render();size();window.READY=1});
