// PROTOTYPE. The parts all three takes share: covers, the progress line, controls and plain lists. Layout is each take's own.
const P={play:'<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',pause:'<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none"/>',
next:'<path d="M5 5v14l10-7z" fill="currentColor" stroke="none"/><path d="M18.5 5v14"/>',prev:'<path d="M19 5v14L9 12z" fill="currentColor" stroke="none"/><path d="M5.5 5v14"/>',
search:'<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',moon:'<path d="M19 14.5A8 8 0 0 1 9.5 5 8 8 0 1 0 19 14.5z"/>',list:'<path d="M4 7h16M4 12h16M4 17h10"/>',heart:'<path d="M12 20S4 15 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3C20 15 12 20 12 20z"/>',
text:'<path d="M5 6h14M5 10h9M5 14h14M5 18h7"/>',mark:'<path d="M7 4h10v16l-5-4-5 4z"/>',back:'<path d="M5 5v5h5"/><path d="M5.5 10a8 8 0 1 1-1 5"/>',fwd:'<path d="M19 5v5h-5"/><path d="M18.5 10a8 8 0 1 0 1 5"/>',
x:'<path d="m7 7 10 10M17 7 7 17"/>',down:'<path d="m5 9 7 7 7-7"/>',left:'<path d="m15 5-7 7 7 7"/>',grip:'<path d="M5 9h14M5 15h14"/>',shuffle:'<path d="M3 7h4l9 10h5M3 17h4l3-3.500M13 10l3-3h5M18.500 4.500 21 7l-2.500 2.500M18.500 14.500 21 17l-2.500 2.500"/>',repeat:'<path d="M4 11V9a2 2 0 0 1 2-2h13M16.500 4.500 19 7l-2.500 2.500M20 13v2a2 2 0 0 1-2 2H5M7.500 19.500 5 17l2.500-2.500"/>'};
const ic=(n,z=24)=>`<svg class="ic" width="${z}" height="${z}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;
const pic=(id,h)=>`<img class="art" src="${src(id)}" alt="" style="height:${h}px;width:${h/LIB[id].r}px;--d:${h-h/LIB[id].r}px">`;
const esc=s=>s.replace(/[&<>"]/g,c=>'&#'+c.charCodeAt()+';');
// Type size from the room available, so a long word never breaks.
const fs=(t,w,max,min=17)=>Math.max(min,Math.round(Math.min(max,w/(Math.max(...t.split(' ').map(x=>x.length))*.63),Math.sqrt(w*max*3.4/(t.length*.62)))));


// The line: a wave for a Track, one arch per Chapter for a Book, swells for an Episode.
let T=0,AMP=1;const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
const SHP={album:(x,t,a)=>.5+.42*a*Math.sin(x*26+t)*Math.sin(Math.PI*x)**.6*(.55+.45*Math.sin(x*7+t*.3)),
 episode:x=>{const s=[0,.18,.47,.71,1];let i=0;while(x>s[i+1])i++;const u=(x-s[i])/(s[i+1]-s[i]);return.12+(.35+s[i+1]-s[i])*1.15*Math.sin(Math.PI*u)**.8},
 book:x=>{const s=[0,.13,.24,.78,.9,1],h=[.3,.24,1,.3,.24];let i=0;while(x>s[i+1]&&i<4)i++;const u=(x-s[i])/(s[i+1]-s[i]);return.06+h[i]*.86*Math.sin(Math.PI*u)**.7}};
const F0={album:.5,episode:.12,book:.06},at=id=>{const v=view(id),q=Math.min(1,v.pos/v.len);return v.k==='book'?.24+q*.54:q};
const line=(id,w,h)=>`<svg class="ln" data-id="${id}" data-w="${w}" data-h="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path class="r"/><path class="g"/>${h>40?`<circle r="${h>110?9:6}"/>`:''}</svg>`;
// The same line stood upright. f is how much of it is behind the listener (0 to 1).
const vline=(id,f,big)=>`<span class="vl"><svg class="ln up" data-id="${id}" data-f="${f??''}" data-big="${big?1:''}" viewBox="0 0 64 100" preserveAspectRatio="none" aria-hidden="true"><path class="r"/><path class="g"/></svg>${f==null?'<i></i>':''}</span>`;
function draw(only){document.querySelectorAll('.ln').forEach(s=>{const id=s.dataset.id,now=id===cur();if(only&&!now)return;const k=LIB[id].k,a=now?AMP:.4,t=now?T:id.length;
  if(s.classList.contains('up')){const f=s.dataset.f,x=f===''?at(id):+f,pt=u=>22+(SHP[k](Math.min(.9999,u),t,a)-F0[k])*(s.dataset.big?34:16),seg=(p,q)=>{let d='';for(let i=0;i<=60;i++){const u=p+(q-p)*i/60;d+=(i?'L':'M')+pt(u).toFixed(1)+' '+(u*100).toFixed(2)}return d};
    s.children[0].setAttribute('d',x<1?seg(x,1):'');s.children[1].setAttribute('d',x>0?seg(0,x):'');const c=s.nextElementSibling;if(c){c.style.top=x*100+'%';c.style.left=pt(x)+'px'}return}
  const w=+s.dataset.w,h=+s.dataset.h,x=at(id),y=u=>h-4-SHP[k](Math.min(.9999,u),t,a)*(h-10),seg=(p,q)=>{let d='';for(let i=0;i<=110;i++){const u=p+(q-p)*i/110;d+=(i?'L':'M')+(u*w).toFixed(1)+' '+y(u).toFixed(1)}return d};
  s.children[0].setAttribute('d',seg(x,1));s.children[1].setAttribute('d',seg(0,x));if(s.children[2]){s.children[2].setAttribute('cx',x*w);s.children[2].setAttribute('cy',y(x))}})}
(function loop(){const to=S.playing?1:.18;if(!still&&cur()&&(S.playing||Math.abs(AMP-to)>.01)){AMP+=(to-AMP)*.07;T+=.03;draw(true)}requestAnimationFrame(loop)})();
const GL={book:'M1 10C1 2 9 2 9 10C9 2 17 2 17 10C17 2 25 2 25 10',album:'M1 6C4 0 7 0 10 6S16 12 19 6 24 1 25 3',episode:'M1 10C1 5 7 5 7 10C7-1 19-1 19 10C19 5 25 5 25 10'};
const NAME={album:'Music',book:'Books',episode:'Shows'};
const mark=k=>`<svg class="mk" viewBox="0 0 26 12" role="img" aria-label="${NAME[k]}"><path d="${GL[k]}"/></svg>`;

const TRY=['night','small hours','holmes','wells'];
const kind=x=>x.ty==='Track'?`Track, ${x.s}`:x.s?`${x.ty}, ${x.s}`:x.ty;
const none=()=>`<p class="em">Nothing called “${esc(S.q)}” in your music, Books or Shows.</p>`;
