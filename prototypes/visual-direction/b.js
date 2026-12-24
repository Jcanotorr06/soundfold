// B, Organic. Every work brings its own flat colour. The tile's silhouette names the Medium, and it fills as you listen.
V.B=(()=>{
const SH={book:'book',album:'album',episode:'ep'},LN={album:'Music',book:'Books',episode:'Shows'};
const tile=(id,c='',inner='')=>{const i=LIB[id],v=view(id),live=id===cur();return`<div class="b-tile b-${SH[i.k]} ${i.r>1?'tall':'sq'} ${live?'live':''} ${c}" style="${vars(pal('B',id))};--p:${v.p}"><i class="b-fill"></i>${pic(id)}${inner}</div>`};
const item=(id,c='')=>`<button class="b-item ${c}" data-play="${id}" data-f="${id}">${tile(id)}<b>${view(id).i.k==='album'?LIB[id].t:view(id).title}</b><span>${LIB[id].by}</span></button>`;
const nav=on=>`<nav class="b-nav">${[['home','home','Home'],['library','lib','Library'],['x','search','Search']].map(([k,i,l])=>`<button ${k!=='x'?`data-go="${k}"`:''} class="${k===on?'on':''}" aria-label="${l}">${ic(i)}${k===on?`<b>${l}</b>`:''}</button>`).join('')}</nav>`;
const mini=()=>{const v=view(cur());return`<div class="b-mini" style="${vars(pal('B',v.id))};--p:${v.p}"><i class="b-side"></i><button data-go="player">${pic(v.id)}</button><button data-go="player" class="b-mt"><b>${v.title}</b><span>${v.left}</span></button>${playBtn('b-mp',24)}</div>`};
const bubble=id=>`<button class="b-bub" data-play="${id}" data-f="${id}" style="${vars(pal('B',id))};--p:${view(id).p}"><i class="b-side"></i>${pic(id)}<span><b>${LIB[id].t}</b><span>${LIB[id].by}, ${status(id)}</span></span></button>`;
const now=()=>{const v=view(cur());return`<div class="b-now"><button data-go="player" class="b-nt">${tile(v.id,'big')}</button><div class="b-nx"><b>${v.title}</b><span>${v.i.k==='book'?`Chapter ${v.num}. `:''}${v.left}</span></div>${playBtn('b-play',34)}</div>`};
const leaf=l=>{const p=pal('B',l.c[0]);return`<button class="b-item" data-play="${l.c[0]}"><div class="b-tile b-leaf" style="${vars(p)}">${l.c.map(c=>`<u style="background:${pal('B',c).fill}">${pic(c)}</u>`).join('')}</div><b>${l.t}</b><span>${l.n} Tracks</span></button>`};
const pt=(v,d)=>`<h1 style="font-size:${fit(v.title,...(d==='tv'?[104,66]:d==='desktop'?[72,46]:[42,27]))}px">${v.title}</h1><p>${v.i.k==='book'?`Chapter ${v.num}: ${v.line}`:v.i.k==='album'?`${v.by}, ${v.line}`:v.by}</p>`;
const player=(d,dock)=>{const v=view(cur());return`<div class="b-player ${dock?'dock':''}" data-now style="${vars(pal('B',v.id))};--p:${v.p};--q:${v.pos/v.len}"><i class="b-fill"></i><div class="b-pa ${v.i.r>1?'tall':'sq'} b-${SH[v.i.k]}">${pic(v.id)}</div><div class="b-pt">${pt(v,dock?'phone':d)}</div>
 <div class="b-pc"><div class="b-bar"><i></i></div><div class="b-times"><span data-pos>${mmss(v.pos)}</span><b>${v.left}</b><span data-rem>−${mmss(v.len-v.pos)}</span></div><div class="b-ctl">${skip(v,-1,'b-sk',34)}${playBtn('b-pp',42)}${skip(v,1,'b-sk',34)}</div><div class="b-tools">${v.tools.map(t=>`<button aria-label="${t[0]}">${t[1]==='speed'?`<b>${t[0]}</b>`:ic(t[1],22)}</button>`).join('')}</div></div></div>`};
return{
home(d){const pk=parked();
 if(d==='tv')return`<h1 class="b-tvh">Pick it back up</h1><div class="b-tvrow">${['moby','bridge','baker','middle','halogen','worms'].map(id=>`<button data-f="${id}" data-play="${id}" style="${vars(pal('B',id))};--p:${view(id).p}" class="b-slab b-${SH[LIB[id].k]}"><i class="b-fill"></i>${pic(id)}<div><b>${view(id).title}</b><span>${LIB[id].by}</span><span>${status(id)}</span></div></button>`).join('')}</div>`;
 const top=`<h1>Pick it <br>back up</h1><div class="b-quilt">${now()}${pk.map(id=>item(id,'pk')).join('')}</div>`;
 const rest=`<h2>Fresh Episodes</h2><div class="b-bubs">${EPS.map(bubble).join('')}</div><h2>Just arrived</h2><div class="b-grid">${['garden','halogen','fruit','middle','mono','time'].map(id=>item(id)).join('')}</div><h2>Playlists</h2><div class="b-grid">${LISTS.map(leaf).join('')}</div>`;
 return d==='desktop'?`${nav('home')}<div class="scroll b-main">${top}${rest}</div>${player(d,1)}`:`<div class="scroll">${top}${rest}</div>${nav('home')}`},
library(d){const m=S.lib,L=m==='book'?BOOKS:m==='album'?ALBUMS:null;
 const body=L?`<div class="b-grid">${L.map(id=>item(id)).join('')}</div>`:SHOWS.map(s=>`<div class="b-show"><div class="b-tile b-ep sq" style="${vars(pal('B',s))};--p:0">${pic(s)}</div><h3>${LIB[s].by}</h3></div><div class="b-bubs">${Object.keys(LIB).filter(e=>LIB[e].by===LIB[s].by).map(bubble).join('')}</div>`).join('');
 return`${d==='desktop'?nav('library'):''}<div class="scroll ${d==='desktop'?'b-main':''}"><h1>${LN[m]}</h1><div class="b-seg">${Object.entries(LN).map(([k,l])=>`<button data-lib="${k}" class="${k===m?'on':''}"><u class="b-${SH[k]}"></u>${l}</button>`).join('')}</div>${body}</div>${d==='desktop'?player(d,1):d==='tv'?'':mini()+nav('library')}`},
player:d=>player(d),
after(f,s){if(S.device==='tv'&&!f.querySelector('.foc'))f.querySelector(`[data-f="${cur()}"]`)?.classList.add('foc')}
}})();
