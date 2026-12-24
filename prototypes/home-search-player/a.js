// PROTOTYPE. A, Three lines. Home opens with all three Places at once; the one playing is simply the biggest.
V.A=(()=>{
const nav=(on,d)=>`<nav class="nav">${[['home','Home'],['library','Library'],['search','Search']].map(([k,l])=>`<button data-go="${k}" class="${k===on?'on':''}">${l}</button>`).join('')}</nav>`;
// The bar at the bottom carries the current Medium and both Parked ones, so any of them is one tap away from anywhere.
const cap=()=>{const id=cur();if(!id&&!S.parked.length)return'';const v=id&&view(id),main=S.ended?`<button data-go="player" class="a-ct"><b>${LIB[S.ended].t} has ended</b><span>Carry on with</span></button>`:id?`<button data-go="player" class="a-cv" aria-label="Open the player">${pic(id,48)}</button><button data-go="player" class="a-ct"><b>${v.title}</b>${line(id,150,18)}</button>${playBtn(26)}`:'';
 return`<div class="a-cap">${main}${(S.ended?offers():parkedIds().map(id=>({id}))).slice(0,2).map(o=>`<button class="a-pk" data-play="${o.id}" aria-label="Resume ${LIB[o.id].t}">${pic(o.id,40)}</button>`).join('')}</div>`};
const dock=(on,d,c=1)=>`<div class="dock">${note()}<div class="dk">${c?cap():''}${d==='phone'?nav(on):''}</div></div>${d==='desktop'?`<div class="a-top">${nav(on)}</div>`:''}`;
const band=(id,big,d,why)=>{const v=view(id),desk=d==='desktop',h=desk?(big?330:240):big?168:80,w=desk?(big?480:360):big?350-h/v.i.r-16:210;
 return`<section class="a-bd ${big?'big':''}"><div class="a-in">${big&&!why?`<button data-go="player" aria-label="Open the player">${pic(id,h)}</button>`:`<button data-play="${id}" aria-label="Resume ${v.title}">${pic(id,h)}</button>`}
 <div class="a-tx"><h${big?1:2} style="font-size:${fs(v.title,w,desk?(big?46:32):big?30:20)}px">${v.title}</h${big?1:2}><p>${v.k==='episode'||big?v.by:''}${v.k==='episode'||big?'<br>':''}${why||status(id)}</p>${big?(why?resume(id,40):playBtn(40)):''}</div>
 ${big?'':`<div class="a-ac">${resume(id,26)}<button class="a-x" data-dismiss="${v.k}" aria-label="Put ${v.title} away">${ic('x',18)}</button></div>`}</div>${line(id,desk?(big?560:360):390,desk?90:big?60:34)}</section>`};
const bands=d=>{if(!cur()&&!S.parked.length)return`<div class="a-none"><h1>Nothing started yet</h1><p>Whatever you play stays here until you finish it: one Queue, one Book and one Episode.</p></div>`;
 if(S.ended){const[o,...r]=offers();return`<div class="a-end"><p>${LIB[S.ended].t} has ended.</p></div>${o?band(o.id,1,d,o.why):''}${r.slice(0,2).map(x=>band(x.id,0,d,x.why)).join('')}`}
 return band(cur(),1,d)+parkedIds().map(id=>band(id,0,d)).join('')};
const W=d=>d==='desktop'?1160:350;
return{name:'Three lines',
home:d=>`<div class="scroll"><div class="a-bands">${bands(d)}</div><h2>New Episodes</h2>${eps(EPS)}<h2>Just added</h2>${rows(ADDED,W(d),d==='desktop'?220:150,d==='desktop'?20:12,1)}${S.recent.length?`<h2>Recent Queues</h2>${recents()}`:''}<h2>Playlists</h2>${lists()}</div>${dock('home',d,d==='desktop'?0:0)}`,
library:d=>`<div class="scroll"><div class="words a-w">${['album','book','episode'].map(k=>`<button data-lib="${k}" class="${k===S.lib?'on':''}">${NAME[k]}</button>`).join('')}</div>${shelf(S.lib,W(d),d==='desktop'?230:160,d==='desktop'?20:12)}</div>${dock('library',d)}`,
search:d=>`<div class="scroll"><div class="a-sf">${field('Music, Books and Shows')}<div class="flt">${[['all','All'],['album','Music'],['book','Books'],['episode','Shows']].map(([k,l])=>`<button data-filter="${k}" class="${S.filter===k?'on':''}">${l}</button>`).join('')}</div></div><div class="res">${V.A.results()}</div></div>${dock('search',d)}`,
// One ranked list. The small shape says which Medium each result belongs to.
results(){if(!S.q)return`<h3>Recent searches</h3><div class="try">${TRY.map(q=>`<button data-say="${q}">${q}</button>`).join('')}</div>`;const r=find(S.q).filter(x=>S.filter==='all'||x.k===S.filter);
 return r.length?`<div class="li a-r">${r.slice(0,14).map(x=>`<button ${hit(x)}><i>${pic(x.id,x.w>=2.9?64:48)}</i><span><b>${x.t}</b><span>${mark(x.k)}${kind(x)}</span></span></button>`).join('')}</div>`:none()},
player(d){if(S.ended||!cur()){const o=offers();return`<div class="a-pl"><div class="a-ph">${`<button class="pb" data-go="home" aria-label="Close the player">${ic('down',28)}</button>`}</div><div class="a-fin"><h1>${S.ended?`${LIB[S.ended].t} has ended`:'Nothing started yet'}</h1>${o.length?`<p>Carry on with</p><div class="a-of">${o.map(x=>`<button data-play="${x.id}">${pic(x.id,d==='desktop'?260:o.length>2?130:170)}<b>${LIB[x.id].t}</b><span>${x.why}</span></button>`).join('')}</div>`:''}</div></div>`}
 const v=view(cur()),desk=d==='desktop',h=desk?480:324;
 return`<div class="a-pl"><div class="a-ph"><button class="pb" data-go="home" aria-label="Close the player">${ic('down',28)}</button><div>${parkedIds().map(id=>`<button class="a-pk" data-play="${id}" aria-label="Resume ${LIB[id].t}">${pic(id,42)}</button>`).join('')}</div></div>
 <div class="a-art"><div class="cv"><img class="glow" src="${RAW[art(v.id)].glow}" alt="">${pic(v.id,h)}</div></div><div class="a-pt"><h1 style="font-size:${fs(v.title,desk?560:346,desk?64:34,24)}px">${v.title}</h1><p>${v.sub}</p></div>
 <div class="a-sc">${line(v.id,desk?620:390,desk?150:84)}${times(v)}</div>${ctl(v,62)}${tools(v)}</div>${S.notice?`<div class="dock">${note()}</div>`:''}${S.sheet?`<div class="sheet"><button class="pb" data-sheet="" aria-label="Close">${ic('down',26)}</button>${list(cur())}</div>`:''}`}}
})();
