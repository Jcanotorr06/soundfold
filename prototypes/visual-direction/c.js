// C, Fluid. The cover is the light source. No cards: covers share one HEIGHT, and a single line carries progress everywhere.
V.C=(()=>{
let AMP=1;const LN={album:'Music',book:'Books',episode:'Shows'},RIB=()=>[parked()[0],cur(),parked()[1],...['middle','halogen','hound','worms','fruit'].filter(x=>x!==cur()&&!parked().includes(x))];
// The line. A Track undulates; a Book arches once per Chapter, the current one tallest; an Episode swells per segment.
const F={album:(x,t)=>.5+.42*AMP*Math.sin(x*26+t)*Math.sin(Math.PI*x)**.6*(.55+.45*Math.sin(x*7+t*.3)),
 episode:(x)=>{const s=[0,.18,.47,.71,1];let i=0;while(x>s[i+1])i++;const u=(x-s[i])/(s[i+1]-s[i]);return.12+(.35+s[i+1]-s[i])*1.15*Math.sin(Math.PI*u)**.8},
 book:(x)=>{const s=[0,.13,.24,.78,.9,1],h=[.3,.24,1,.3,.24];let i=0;while(x>s[i+1]&&i<4)i++;const u=(x-s[i])/(s[i+1]-s[i]);return.06+h[i]*.86*Math.sin(Math.PI*u)**.7}};
const at=(k,q)=>k==='book'?.24+q*.54:q;
const curve=(k,w,h,t,a=0,b=1)=>{let d='';const n=110;for(let i=0;i<=n;i++){const x=a+(b-a)*i/n;d+=(i?'L':'M')+(x*w).toFixed(1)+' '+(h-4-F[k](Math.min(.9999,x),t)*(h-10)).toFixed(1)}return d};
const line=(id,w,h)=>`<svg class="c-line" data-k="${LIB[id].k}" data-id="${id}" data-w="${w}" data-h="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path class="r"/><path class="g"/><circle r="${h>150?11:6}"/></svg>`;
const draw=(t)=>document.querySelectorAll('.c-line').forEach(s=>{const{k,id,w,h}=s.dataset,v=view(id),x=at(k,v.pos/v.len),[r,g,c]=s.children;r.setAttribute('d',curve(k,+w,+h,t,x,1));g.setAttribute('d',curve(k,+w,+h,t,0,x));c.setAttribute('cx',x*w);c.setAttribute('cy',h-4-F[k](x,t)*(h-10))});
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;let T=0;(function loop(){const to=S.playing?1:.18;if(S.variant==='C'&&!still&&(S.playing||Math.abs(AMP-to)>.01)){AMP+=(to-AMP)*.07;T+=.03;draw(T)}requestAnimationFrame(loop)})();
const nav=on=>`<nav class="c-nav">${[['home','Home'],['library','Library'],['x','Search']].map(([k,l])=>`<button ${k!=='x'?`data-go="${k}"`:''} class="${k===on?'on':''}">${l}</button>`).join('')}</nav>`;
const cap=(on)=>{const v=view(cur());return`<div class="c-cap"><button data-go="player">${pic(v.id)}</button><button data-go="player" class="c-ct"><b>${v.title}</b>${line(v.id,150,20)}</button>${playBtn('c-cp',28)}</div>`};
const ribbon=(h)=>`<div class="c-rib row" style="--h:${h}px">${RIB().map(id=>`<button data-c="${id}" data-f="${id}" style="--w:${h/LIB[id].r}px">${pic(id)}</button>`).join('')}</div>`;
const words=(id,d)=>{const v=view(id),b=d==='tv'?[108,66]:d==='desktop'?[66,42]:[38,25];return`<h1 style="font-size:${fit(v.title,...b)}px">${v.title}</h1><p>${v.i.k==='book'?`${v.by}. Chapter ${v.num}, ${v.left}`:`${v.by}. ${status(id)}`}</p>`};
const rows=(ids,W,H,gap=10,mk=0)=>{ // justified rows: any mix of proportions fills the width at one height
 const out=[];let r=[],s=0;for(const id of ids){r.push(id);s+=1/LIB[id].r;if(s*H+gap*(r.length-1)>=W*.93){out.push([r,(W-gap*(r.length-1))/s]);r=[];s=0}}if(r.length)out.push([r,H]);
 return`<div class="c-rows">${out.map(([r,h])=>`<div style="gap:${gap}px">${r.map(id=>`<button data-play="${id}" data-f="${id}" style="width:${h/LIB[id].r}px">${pic(id)}<b>${LIB[id].t}</b><span>${mk?mark(id):''}${LIB[id].by}</span></button>`).join('')}</div>`).join('')}</div>`};
// Small mark in mixed lists: arches for a Book, a wave for music, two swells for an Episode.
const GL={book:'M1 10C1 2 9 2 9 10C9 2 17 2 17 10C17 2 25 2 25 10',album:'M1 6C4 0 7 0 10 6S16 12 19 6 24 1 25 3',episode:'M1 10C1 5 7 5 7 10C7-1 19-1 19 10C19 5 25 5 25 10'};
const mark=id=>`<svg class="c-mk" viewBox="0 0 26 12" role="img" aria-label="${LIB[id].k}"><path d="${GL[LIB[id].k]}"/></svg>`;
const eps=l=>`<div class="c-eps">${l.map(id=>`<button data-play="${id}" data-f="${id}">${pic(id)}<span><b>${LIB[id].t}</b><span>${LIB[id].by}, ${status(id)}</span></span></button>`).join('')}</div>`;
const lists=()=>`<div class="c-lists">${LISTS.map(l=>`<button data-play="${l.c[0]}"><span>${l.c.map(c=>`<img src="${src(c)}" alt="">`).join('')}</span><b>${l.t}</b><em>${l.n} Tracks</em></button>`).join('')}</div>`;
return{
ambient(f,id){const a=f.querySelector('.amb'),key=id+S.theme;if(a.dataset.id===key)return;a.dataset.id=key;const i=new Image;i.src=RAW[art(id)][S.theme==='dark'?'night':'light'].img;i.className='c-l'+(a.firstChild?'':' in');a.append(i);if(a.children.length>1)requestAnimationFrame(()=>requestAnimationFrame(()=>i.classList.add('in')));setTimeout(()=>{while(a.children.length>1&&a.lastChild===i&&a.firstChild!==i)a.firstChild.remove()},1300)},
home(d){const id=S.focus||cur();
 if(d==='tv')return`<div class="c-hero">${ribbon(520)}<div class="c-w">${words(id,d)}</div>${line(id,1920,170)}</div>`;
 const more=`<h2>New Episodes</h2>${eps(EPS)}<h2>Just added</h2>${rows(['garden','halogen','time','mono','middle','white','frank','fruit'],d==='desktop'?1160:350,d==='desktop'?230:158,d==='desktop'?20:12,1)}<h2>Playlists</h2>${lists()}`;
 return`<div class="scroll"><div class="c-hero">${ribbon(d==='desktop'?380:330)}<div class="c-w">${words(id,d)}</div>${line(id,d==='desktop'?1280:390,d==='desktop'?110:80)}<button class="c-go" data-toggle aria-label="Play or pause">${ic(S.playing&&id===cur()?'pause':'play',d==='desktop'?44:38)}</button></div>${more}</div>${nav('home')}`},
library(d){const m=S.lib,cp=S.density==='compact',many=l=>[0,1,2,3].flatMap(k=>[...l.slice(k),...l.slice(0,k)]),W=d==='tv'?1740:d==='desktop'?1160:350,H=(d==='tv'?330:d==='desktop'?240:165)*(cp?.68:1);
 const body=m==='episode'?SHOWS.map(s=>`<div class="c-show">${pic(s)}<h3>${LIB[s].by}</h3></div>${eps(Object.keys(LIB).filter(e=>LIB[e].by===LIB[s].by))}`).join(''):rows(many(m==='book'?BOOKS:ALBUMS),W,m==='album'?H*.95:H,(d==='phone'?12:20)*(cp?.7:1));
 return`<div class="scroll"><div class="c-heads">${Object.entries(LN).map(([k,l])=>`<button data-lib="${k}" class="${k===m?'on':''}">${l}</button>`).join('')}</div>${body}</div>${d==='tv'?'':`<div class="c-dock">${cap()}${d==='phone'?nav('library'):''}</div>${d==='desktop'?nav('library'):''}`}`},
player(d){const v=view(cur()),b=d==='tv'?[112,70]:d==='desktop'?[78,48]:[44,29],[w,h]=d==='tv'?[920,300]:d==='desktop'?[620,210]:[390,120];
 return`<div class="c-player ${v.i.r>1?'tall':'sq'}"><div class="c-bleed"><img class="c-glow" src="${RAW[art(v.id)].glow}" alt="">${pic(v.id)}</div><div class="c-pt"><h1 style="font-size:${fit(v.title,...b)}px">${v.title}</h1><p>${v.i.k==='book'?`Chapter ${v.num}, ${v.line}`:v.i.k==='album'?`${v.by}, ${v.line}`:v.by}</p></div>
 <div class="c-scrub">${line(v.id,w,h)}<div class="c-times"><span data-pos>${mmss(v.pos)}</span><span>${v.left}</span><span data-rem>−${mmss(v.len-v.pos)}</span></div></div><div class="c-ctl"><button class="c-t" aria-label="${v.tools[0][0]}">${v.tools[0][1]==='speed'?v.tools[0][0]:ic(v.tools[0][1])}</button>${skip(v,-1,'c-b',38)}${playBtn('c-pp',62)}${skip(v,1,'c-b',38)}<button class="c-t" aria-label="${v.tools[2][0]}">${ic('list')}</button></div></div>`},
focus(f,id){const w=f.querySelector('.c-w');if(!w)return;w.innerHTML=words(id,S.device);const l=f.querySelector('.c-hero>.c-line');l.dataset.k=LIB[id].k;l.dataset.id=id;draw(T);f.querySelectorAll('[data-c]').forEach(b=>b.classList.toggle('mid',b.dataset.c===id));bar()},
after(f,s){draw(T);const r=f.querySelector('.c-rib');if(!r){if(S.device==='tv'){const e=f.querySelector(`[data-f="${cur()}"]`)||f.querySelector('[data-f]');if(e){e.classList.add('foc');S.focus=e.dataset.f;paint(f)}}return}const bs=[...r.children],id=S.focus||cur();
 const set=id=>{if(id!==S.focus){S.focus=id;paint(f);V.C.focus(f,id)}};S.focus=id;V.C.focus(f,id);const tgt=bs.find(b=>b.dataset.c===id);if(tgt)r.scrollLeft=tgt.offsetLeft+tgt.offsetWidth/2-r.clientWidth/2;
 if(S.device==='tv')tgt?.classList.add('foc');
 else r.onscroll=()=>{const c=r.scrollLeft+r.clientWidth/2;let best,bd=1e9;for(const b of bs){const e=Math.abs(b.offsetLeft+b.offsetWidth/2-c);if(e<bd){bd=e;best=b}}set(best.dataset.c)};
 bs.forEach(b=>b.onclick=()=>{if(b.dataset.c===S.focus){const k=LIB[S.focus].k;S.place[k]=S.focus;S.medium=k;S.playing=true;render()}else r.scrollTo({left:b.offsetLeft+b.offsetWidth/2-r.clientWidth/2,behavior:'smooth'})})}
}})();
