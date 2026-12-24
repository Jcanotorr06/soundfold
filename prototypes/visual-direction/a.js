// A, Editorial. The sheet takes the cover's colour. Covers are never cropped: equal AREA, standing on one baseline.
V.A=(()=>{
const LN={book:'Books',album:'Music',episode:'Shows'};
// equal area: a tall cover is narrower and taller than a square one, never smaller
const plate=(id,s,cap=1)=>{const r=LIB[id].r,w=Math.round(s/Math.sqrt(r));return`<button class="a-plate" data-play="${id}" data-f="${id}" style="width:${w}px">${pic(id)}${cap?`<span><b>${LIB[id].t}</b><i>${LIB[id].by}</i></span>`:''}</button>`};
const nav=on=>`<nav class="a-nav">${[['home','Home'],['library','Library'],['search','Search']].map(([k,l])=>`<button ${k!=='search'?`data-go="${k}"`:''} class="${k===on?'on':''}">${l}</button>`).join('')}</nav>`;
const strip=()=>{const v=view(cur());return`<div class="a-strip" data-now style="--q:${v.pos/v.len}"><button data-go="player" class="a-sart">${pic(v.id)}</button><button data-go="player" class="a-stxt"><b>${v.title}</b><i>${v.i.k==='book'?`${v.unit} ${v.num}`:v.by}</i></button>${skip(v,-1,'a-sb')}${playBtn('a-sb',30)}${skip(v,1,'a-sb')}</div>`};
const lead=(d)=>{const v=view(cur());const big=d==='tv'?[250,120]:d==='desktop'?[146,84]:[80,50];
 return`<section class="a-lead"><h1 style="font-size:${fit(v.title,...big)}px">${nb(v.title)}</h1><div class="a-lr"><div class="a-lt"><p class="a-num">${v.num}<small>${v.of}</small></p>${v.i.k==='episode'?'':`<p>${v.line}</p>`}<p><i>${v.by}</i></p><p>${v.left}</p>${playBtn('a-play',d==='tv'?44:28)}</div><button data-go="player" class="a-la" style="--w:${1/Math.sqrt(v.i.r)}">${pic(v.id)}</button></div></section>`};
const wait=()=>`<section class="a-wait"><h2>Waiting for you</h2>${parked().map(id=>`<button data-play="${id}"><span class="a-w">${plateArt(id,84)}</span><span><b>${view(id).title}</b><i>${LIB[id].by}</i><em>${status(id)}</em></span></button>`).join('')}</section>`;
const plateArt=(id,s)=>`<span class="a-pa" style="width:${Math.round(s/Math.sqrt(LIB[id].r))}px">${pic(id)}</span>`;
const eps=(l=EPS)=>`<section class="a-eps"><h2>New Episodes</h2>${l.map(id=>{const i=LIB[id];return`<button data-play="${id}"><span class="a-day">${i.d[1]}<small>${i.d[0]}</small></span><span><b>${i.t}</b><i>${i.by}</i><em>${hm(i.len/3600)}</em></span></button>`}).join('')}</section>`;
const lists=()=>`<section class="a-lists"><h2>Playlists</h2>${LISTS.map(l=>`<button data-play="${l.c[0]}"><b>${l.t}</b><span class="a-fan">${l.c.map(c=>pic(c)).join('')}</span><em>${l.n} Tracks</em></button>`).join('')}</section>`;
const wall=(s)=>`<section class="a-wall"><h2>Lately added</h2><div class="a-hang">${['garden','halogen','hound','middle','white','fruit','time','mono'].map(id=>plate(id,s)).join('')}</div></section>`;
return{
home(d){
 if(d==='tv')return`<div class="view">${lead(d)}<div class="a-tvrow">${['moby','bridge','baker','middle','halogen','hound','fruit','worms','time'].map(id=>plate(id,232,0)).join('')}</div></div>`;
 if(d==='desktop')return`${nav('home')}<div class="scroll a-main">${lead(d)}<div class="a-two">${wait()}${eps()}</div>${wall(190)}${lists()}</div>${strip()}`;
 return`<div class="scroll">${lead(d)}${wait()}${wall(150)}${eps()}${lists()}</div>${nav('home')}`},
library(d){const m=S.lib,z=d==='tv'?260:d==='desktop'?200:158;
 const heads=`<div class="a-heads">${[m,...Object.keys(LN).filter(x=>x!==m)].map(k=>`<button data-lib="${k}" class="${k===m?'on':''}">${LN[k]}</button>`).join('')}</div>`;
 const body=m==='book'?`<div class="a-shelf">${BOOKS.map(id=>`<button class="a-book" data-play="${id}" data-f="${id}">${plateArt(id,z)}<b>${LIB[id].t}</b><i>${LIB[id].by}</i><em>${LIB[id].p?Math.round(LIB[id].p*100)+'% heard':hm(LIB[id].h)}</em></button>`).join('')}</div>`
  :m==='album'?`<div class="a-index">${[...ALBUMS].sort((a,b)=>LIB[a].by.localeCompare(LIB[b].by)).map(id=>`<button data-play="${id}" data-f="${id}"><span><b>${LIB[id].by}</b><i>${LIB[id].t}</i><em>${LIB[id].y}, ${LIB[id].tr[1]} Tracks</em></span>${plateArt(id,d==='phone'?92:128)}</button>`).join('')}</div>`
  :`<div class="a-shows">${SHOWS.map(id=>`<div>${plateArt(id,d==='phone'?112:170)}<div><h3>${LIB[id].by}</h3>${Object.keys(LIB).filter(e=>LIB[e].k==='episode'&&LIB[e].by===LIB[id].by).map(e=>`<button data-play="${e}" data-f="${e}"><b>${LIB[e].t}</b><em>${LIB[e].d[1]} ${LIB[e].d[2]}, ${status(e)}</em></button>`).join('')}</div></div>`).join('')}</div>`;
 return`${d==='desktop'?nav('library'):''}<div class="scroll ${d==='desktop'?'a-main':''}">${heads}${body}</div>${d==='tv'?'':strip()}${d==='phone'?nav('library'):''}`},
player(d){const v=view(cur()),big=d==='tv'?[180,96]:d==='desktop'?[150,80]:[76,42];
 return`<div class="a-player" data-now style="--q:${v.pos/v.len}"><div class="a-pside"><p class="a-num">${v.num}<small>${v.unit}<br>${v.of}</small></p></div><div class="a-part" style="--w:${1/Math.sqrt(v.i.r)}">${pic(v.id)}</div>
 <div class="a-pt"><h1 style="font-size:${fit(v.title,...big)}px">${nb(v.title)}</h1><p>${v.i.k==='episode'?'':v.line+'<br>'}<i>${v.by}</i></p></div>
 <div class="a-pc"><div class="a-rule"><i></i></div><div class="a-times"><span data-pos>${mmss(v.pos)}</span><span>${v.left}</span><span data-rem>−${mmss(v.len-v.pos)}</span></div>
 <div class="a-ctl">${playBtn('a-play',34)}${skip(v,-1,'a-sb',36)}${skip(v,1,'a-sb',36)}</div><div class="a-tools">${v.tools.map(t=>`<button>${t[0]}</button>`).join('')}</div></div></div>`},
after(f){const t=f.querySelector('.tv [data-f]');if(S.device==='tv'&&!f.querySelector('.foc'))f.querySelector(`[data-f="${cur()}"]`)?.classList.add('foc')}
}})();
