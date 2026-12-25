// PROTOTYPE. Colour extraction, carried over from the visual direction prototype.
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
function pal(id,dark){const r=RAW[art(id)],k=r.key,w=dark?r.night:r.light,field=dark?w.lite:w.dark;return{veil:dark?hex(.2,Math.min(k.C,.04),k.h):hex(.95,Math.min(k.C,.03),k.h),field,ink:readable(dark?.97:.27,Math.min(k.C,dark?.01:.06),k.h,[field],5.5,dark?1:-1)}}
const vars=o=>Object.entries(o).map(([k,v])=>`--${k}:${v}`).join(';');
