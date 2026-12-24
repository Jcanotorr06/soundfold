// PROTOTYPE. Sample library, colour extraction and helpers shared by the three directions.
const LIB = {
  moby:   {k:'book',t:'Moby-Dick',by:'Herman Melville',r:1.5,h:21.23,p:.31,ch:[42,135,'The Whiteness of the Whale',512,1660]},
  middle: {k:'book',t:'Middlemarch',by:'George Eliot',r:1.5,h:32.6,p:.74,ch:[63,86,'Two Temptations',340,1510]},
  time:   {k:'book',t:'The Time Machine',by:'H. G. Wells',r:1.5,h:3.4,p:.5,ch:[8,16,'Explanation',700,1240]},
  garden: {k:'book',t:'The Secret Garden',by:'Frances Hodgson Burnett',r:1.5,h:8.1,p:0,ch:[1,27,'There Is No One Left',0,980]},
  frank:  {k:'book',t:'Frankenstein',by:'Mary Shelley',r:1.5,h:8.6,p:.12,ch:[3,24,'Chapter 3',420,1400]},
  hound:  {k:'book',t:'The Hound of the Baskervilles',by:'Arthur Conan Doyle',r:1,h:6.2,p:.9,ch:[14,15,'The Hound',900,1500]},
  bridge: {k:'album',t:'Sudden Shower',by:'Itō Quartet',r:1,y:2021,tr:[3,9,'Evening at Shin-Ōhashi',134,372]},
  fruit:  {k:'album',t:'Pomegranate',by:'Marisol Vane',r:1,y:2018,tr:[1,12,'Orchard Wall',61,244]},
  halogen:{k:'album',t:'Halogen',by:'Night Tram',r:1,y:2024,tr:[6,10,'Last Carriage',88,201]},
  mono:   {k:'album',t:'Late Portrait',by:'Aman Trio',r:1,y:1997,tr:[2,7,'For Edmond',240,511]},
  white:  {k:'album',t:'Small Rooms',by:'Solveig Hart',r:1,y:2020,tr:[4,8,'Windowsill',30,188]},
  baker:  {k:'episode',a:'hours',t:'The baker who starts at two',by:'Small Hours',r:1,d:['Tue','22','December'],pos:1104,len:2820},
  worms:  {k:'episode',a:'soil',t:'What earthworms know about your lawn',by:'The Soil Report',r:1,d:['Mon','21','December'],pos:0,len:2280},
  pirate: {k:'episode',a:'wave',t:'Pirate radio and the North Sea forts',by:'Long Wave',r:1,d:['Sat','19','December'],pos:0,len:3720},
  nurse:  {k:'episode',a:'hours',t:'Ward 9, half past four',by:'Small Hours',r:1,d:['Tue','15','December'],pos:0,len:2640},
};
const LISTS=[{t:'Sunday, slowly',n:42,c:['fruit','bridge','white']},{t:'Kitchen, loud',n:118,c:['halogen','bridge','mono']}];
const SHOWS=['baker','worms','pirate'], BOOKS=['moby','hound','time','middle','garden','frank'], ALBUMS=['bridge','halogen','fruit','mono','white'], EPS=['worms','pirate','nurse'];
const S={cover:'whole',type:'regular',density:'airy',variant:'C',device:'phone',theme:'light',screen:'home',lib:'book',medium:'book',playing:true,place:{book:'moby',album:'bridge',episode:'baker'},focus:null};

const art=id=>LIB[id]?.a||id, src=id=>ART[art(id)];
const cur=()=>S.place[S.medium], parked=()=>['book','album','episode'].filter(m=>m!==S.medium).map(m=>S.place[m]);
const mmss=s=>{s=Math.max(0,Math.round(s));const h=s/3600|0,m=(s%3600)/60|0,x=String(s%60).padStart(2,'0');return h?`${h}:${String(m).padStart(2,'0')}:${x}`:`${m}:${x}`};
const hm=h=>{const H=Math.floor(h),M=Math.round((h-H)*60);return H?`${H} h ${M} min`:`${M} min`};
const nb=t=>t.replace(/\S+-\S+/g,'<span style="white-space:nowrap">$&</span>');
const pic=(id,c='')=>`<img class="art ${c}" src="${src(id)}" alt="" style="--r:${LIB[id]?.r||1}">`;
const fit=(t,big,small)=>{const n=t.length,w=Math.max(...t.split(" ").map(x=>x.length)),z=n<=11?big:n>=38?small:Math.round(big-(big-small)*(n-11)/27);return Math.min(z,Math.round(big*9.3/w))};
// One view model for the player, whichever Medium it holds.
function view(id){const i=LIB[id];
  if(i.k==='book'){const[c,of,ct,pos,len]=i.ch;return{id,i,title:i.t,by:i.by,line:ct,num:c,of:`of ${of}`,unit:'Chapter',pos,len,p:i.p,left:hm(i.h*(1-i.p))+' left',
    back:15,fwd:30,tools:[['1.2×','speed'],['Sleep','moon'],['Chapters','list'],['Bookmark','mark']]}}
  if(i.k==='album'){const[n,of,tt,pos,len]=i.tr;return{id,i,title:tt,by:i.by,line:i.t,num:n,of:`of ${of}`,unit:'Track',pos,len,p:pos/len,left:`${of-n} Tracks to go`,
    tools:[['Favourite','heart'],['Lyrics','text'],['Queue','list'],['Sleep','moon']]}}
  return{id,i,title:i.t,by:i.by,line:i.by,num:i.d[1],of:i.d[2],unit:i.d[0],pos:i.pos,len:i.len,p:i.pos/i.len,left:hm((i.len-i.pos)/3600)+' left',
    back:15,fwd:30,tools:[['1.4×','speed'],['Sleep','moon'],['Up Next','list'],['Chapters','text']]}}
const status=id=>{const v=view(id),i=v.i;return i.k==='book'?(i.p?`Chapter ${v.num}, ${v.left}`:hm(i.h)):i.k==='album'?`Track ${v.num} of ${i.tr[1]}`:(i.pos?v.left:hm(i.len/3600))};

// ---- Icons
const P={play:'<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',pause:'<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none"/>',
next:'<path d="M5 5v14l10-7z" fill="currentColor" stroke="none"/><path d="M18.5 5v14"/>',prev:'<path d="M19 5v14L9 12z" fill="currentColor" stroke="none"/><path d="M5.500 5v14"/>',
search:'<circle cx="10.500" cy="10.500" r="6"/><path d="m15 15 5 5"/>',home:'<path d="M4 11.500 12 5l8 6.500V20H4z"/>',lib:'<path d="M5 4v16M10 4v16M14.500 4.500l4.500 15"/>',
moon:'<path d="M19 14.500A8 8 0 0 1 9.500 5 8 8 0 1 0 19 14.500z"/>',list:'<path d="M4 7h16M4 12h16M4 17h10"/>',heart:'<path d="M12 20S4 15 4 9.300A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.300C20 15 12 20 12 20z"/>',
text:'<path d="M5 6h14M5 10h9M5 14h14M5 18h7"/>',mark:'<path d="M7 4h10v16l-5-4-5 4z"/>',speed:'<path d="M4 17a8.500 8.500 0 1 1 16 0M12 15l4-6"/>',
back:'<path d="M5 5v5h5"/><path d="M5.500 10a8 8 0 1 1-1 5"/>',fwd:'<path d="M19 5v5h-5"/><path d="M18.500 10a8 8 0 1 0 1 5"/>'};
const ic=(n,z=24)=>`<svg class="ic" width="${z}" height="${z}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;
const playBtn=(cls,z=26)=>`<button class="${cls}" data-toggle aria-label="Play or pause">${ic(S.playing?'pause':'play',z)}</button>`;
const skip=(v,dir,cls,z=28)=>v.back?`<button class="${cls} skip" aria-label="${dir<0?'Back':'Forward'} ${dir<0?v.back:v.fwd} seconds">${ic(dir<0?'back':'fwd',z)}<b>${dir<0?v.back:v.fwd}</b></button>`:`<button class="${cls}" aria-label="${dir<0?'Previous':'Next'} Track">${ic(dir<0?'prev':'next',z)}</button>`;

// ---- Colour. OKLCH throughout, because equal L means equal perceived lightness whatever the hue.
const lin=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}, gam=v=>v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055;
function rgb2lab(r,g,b){r=lin(r);g=lin(g);b=lin(b);const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
  return[.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s]}
function lch2lin(L,C,h){const a=C*Math.cos(h),b=C*Math.sin(h),l=(L+.3963377774*a+.2158037573*b)**3,m=(L-.1055613458*a-.0638541728*b)**3,s=(L-.0894841775*a-1.291485548*b)**3;
  return[4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s]}
function hex(L,C,h){let v;for(let i=0;i<40;i++){v=lch2lin(L,C,h);if(v.every(x=>x>-.0005&&x<1.0005))break;C*=.94}return'#'+v.map(x=>Math.round(255*gam(Math.min(1,Math.max(0,x)))).toString(16).padStart(2,'0')).join('')}
const un=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)), lum=h=>{const[r,g,b]=un(h).map(lin);return .2126*r+.7152*g+.0722*b};
const contrast=(a,b)=>{const x=lum(a),y=lum(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
// Walk lightness until the colour is readable on every background given.
function readable(L,C,h,bgs,min,dir){let c=hex(L,C,h);while(L>.05&&L<.995&&bgs.some(b=>contrast(c,b)<min)){L+=dir*.01;c=hex(Math.min(1,L),C,h)}return c}
const RAW={};
function extract(id,img){const N=40,c=document.createElement('canvas');c.width=c.height=N;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(img,0,0,N,N);const d=x.getImageData(0,0,N,N).data,px=[];
  for(let i=0;i<d.length;i+=4)px.push(rgb2lab(d[i],d[i+1],d[i+2]));
  let K=[...px].sort((a,b)=>a[0]-b[0]).filter((_,i)=>i%(px.length/7|0)===110).slice(0,7).map(p=>[...p]);
  // seed two extra centres on the most colourful pixels so small vivid areas survive
  const viv=[...px].sort((a,b)=>Math.hypot(b[1],b[2])-Math.hypot(a[1],a[2]));K.push([...viv[20]],[...(viv.find(p=>Math.hypot(p[1]-viv[20][1],p[2]-viv[20][2])>.12)||viv[200])]);
  let who;for(let t=0;t<9;t++){who=px.map(p=>{let b=0,bd=9;K.forEach((k,i)=>{const e=(p[0]-k[0])**2*.6+(p[1]-k[1])**2*2+(p[2]-k[2])**2*2;if(e<bd){bd=e;b=i}});return b});K=K.map((k,i)=>{const m=px.filter((_,j)=>who[j]===i);return m.length?[0,1,2].map(q=>m.reduce((a,p)=>a+p[q],0)/m.length):k})}
  const cl=K.map((k,i)=>({L:k[0],C:Math.hypot(k[1],k[2]),h:Math.atan2(k[2],k[1]),n:who.filter(w=>w===i).length/px.length})).filter(k=>k.n>.01);
  const key=[...cl].sort((a,b)=>b.n*Math.max(.001,b.C-.008)-a.n*Math.max(.001,a.C-.008))[0];
  const dh=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));
  const acc=[...cl].filter(k=>dh(k.h,key.h)>.7&&k.C>.05).sort((a,b)=>b.C*b.n**.35-a.C*a.n**.35)[0]||key;
  const grey=px.filter(p=>Math.hypot(p[1],p[2])>.03).length/px.length<.08;
  // Direction C lights the screen with a tiny copy of the cover. Hue is kept, lightness is squeezed into a band text can sit on.
  // Blurred once into a small bitmap, so nothing is blurred while the app runs.
  const soft=(t,pad)=>{const o=document.createElement('canvas');o.width=o.height=128;const z=o.getContext('2d');z.imageSmoothingQuality='high';z.filter='blur(9px)';const m=pad?pad:-14;z.drawImage(t,m,m,128-2*m,128-2*m);return o.toDataURL()};
  const raw=document.createElement('canvas');raw.width=raw.height=10;const rx=raw.getContext('2d');rx.imageSmoothingQuality='high';rx.drawImage(c,0,0,10,10);
  const wash=(lo,hi,cap)=>{const t=document.createElement('canvas');t.width=t.height=10;const y=t.getContext('2d',{willReadFrequently:true});y.imageSmoothingQuality='high';y.drawImage(c,0,0,10,10);const im=y.getImageData(0,0,10,10),e=im.data,all=[];
    for(let i=0;i<e.length;i+=4){const[L,a,b]=rgb2lab(e[i],e[i+1],e[i+2]),C=Math.hypot(a,b),x=hex(lo+(hi-lo)*L,grey?C*.6:Math.min(cap,C*1.7),Math.atan2(b,a));all.push(x);[e[i],e[i+1],e[i+2]]=un(x)}y.putImageData(im,0,0);all.sort((a,b)=>lum(a)-lum(b));return{img:soft(t,0),dark:all[0],lite:all[99]}};
  RAW[id]={key:grey?{...key,C:Math.min(key.C,.012)}:key,acc:grey?{...key,C:.012}:acc,grey,cl:cl.sort((a,b)=>b.n-a.n),glow:soft(raw,20),light:wash(.74,.98,.12),night:wash(.16,.46,.13)}}
const PAL={
  // A: the whole sheet takes one colour, printed with one ink and one spot colour.
  A(id,dark){const{key:k0,acc:a,grey:g}=RAW[art(id)],k={...k0,C:g?k0.C:Math.max(.045,k0.C*1.3)},paper=dark?hex(.24,Math.min(k.C*.7,.055),k.h):hex(.865,Math.min(k.C*.85,.066),k.h),deep=dark?hex(.31,Math.min(k.C*.8,.065),k.h):hex(.8,Math.min(k.C,.082),k.h);
    return{paper,deep,ink:readable(dark?.92:.27,Math.min(k.C,dark?.03:.07),k.h,[paper,deep],8,dark?1:-1),spot:readable(dark?.72:.52,Math.min(a.C*1.3,.17),a.h,[paper],4.5,dark?1:-1)}},
  // B: every work brings its own flat colour. "fill" is the listened-to part.
  B(id,dark){const{key:k,grey:g}=RAW[art(id)],tile=dark?hex(.42,g?.01:Math.max(.07,Math.min(k.C,.11)),k.h):hex(.84,g?.008:Math.max(.075,Math.min(k.C,.12)),k.h),fill=dark?hex(.52,g?.012:Math.max(.09,Math.min(k.C*1.15,.13)),k.h):hex(.74,g?.012:Math.max(.1,Math.min(k.C*1.25,.16)),k.h);
    return{tile,fill,tink:readable(dark?.97:.27,g?.005:.05,k.h,[tile,fill],dark?4.5:5.5,dark?1:-1),page:dark?hex(.185,Math.min(k.C,.014),k.h):hex(.98,Math.min(k.C,.008),k.h),ink:dark?hex(.96,.008,k.h):hex(.25,.03,k.h)}},
  // C: the cover itself is the light. The veil is only as thick as reading demands.
  C(id,dark){const r=RAW[art(id)],k=r.key,w=dark?r.night:r.light,field=dark?w.lite:w.dark;return{veil:dark?hex(.2,Math.min(k.C,.04),k.h):hex(.95,Math.min(k.C,.03),k.h),field,ink:readable(dark?.97:.27,Math.min(k.C,dark?.01:.06),k.h,[field],5.5,dark?1:-1)}}};
const pal=(v,id)=>PAL[v](id,S.theme==='dark'), vars=o=>Object.entries(o).map(([k,v])=>`--${k}:${v}`).join(';');
const V={};
