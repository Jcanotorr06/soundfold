// PROTOTYPE. How the remote moves focus. Everything focusable has class "f" and sits in a group (data-g).
// Arrows move inside a group first, then to the nearest group that way. A group remembers what was last focused in it.
const $=q=>document.querySelector(q),$$=(q,r=document)=>[...r.querySelectorAll(q)];
let mem={},Z=1;
const layer=()=>$('.over .f')?$('.over'):$('.view'),focused=()=>layer().querySelector('.fo'),grp=e=>e.closest('[data-g]');
const keyOf=e=>grp(e).dataset.g+'/'+e.dataset.k,byKey=(k,r=layer())=>k&&$$('.f',r).find(e=>keyOf(e)===k);
const D={l:['left','right',-1,'top','bottom'],r:['right','left',1,'top','bottom'],u:['top','bottom',-1,'left','right'],d:['bottom','top',1,'left','right']};
// How far b is from a in direction d: null when it isn't that way.
function away(a,b,d,strict){const[near,far,s,p,q]=D[d],gap=(b[far]-a[near])*s,mid=((b.left+b.right)/2-(a.left+a.right)/2)*(d==='l'||d==='r')+((b.top+b.bottom)/2-(a.top+a.bottom)/2)*(d==='u'||d==='d');
  if(mid*s<=2*Z||gap<-12*Z)return null;const off=Math.max(0,b[p]-a[q],a[p]-b[q]);if(strict&&off>0)return null;
  return Math.max(0,gap)+off*3+Math.abs((b[p]+b[q])/2-(a[p]+a[q])/2)*.05}
const best=(l,a,d,strict)=>{let r=null,m=1e9;for(const e of l){const x=away(a,e.getBoundingClientRect(),d,strict);if(x!=null&&x<m){m=x;r=e}}return r};
const enter=(g,from,d)=>{const l=$$('.f',g),n=g.dataset.enter;return(n==='on'&&l.find(e=>e.classList.contains('sel')))||(n!=='near'&&l.find(e=>e.dataset.k===mem[g.dataset.g]))||(n==='near'&&from&&best(l,from,d))||l.find(e=>e.dataset.first)||l[0]};
function move(d){const el=focused();if(!el)return;if(el.dataset.a==='seek'&&'lr'.includes(d))return seek(d==='l'?-1:1);
  const g=grp(el),a=el.getBoundingClientRect(),flat='lr'.includes(d);let t=best($$('.f',g).filter(e=>e!==el),a,d,flat);
  if(!t){const to=g.dataset[{l:'left',r:'right',u:'up',d:'down'}[d]];if(to==='-')return;if(to?.[0]==='!')return act(to.slice(1));
    const l=$$('[data-g]',layer()).filter(x=>x!==g&&x.querySelector('.f')),n=(to&&l.find(x=>x.dataset.g===to))||best(l,flat?a:{...rect(g),top:a.top,bottom:a.bottom},d,flat);if(n)t=enter(n,a,d)}
  if(t)setFocus(t)}
const rect=e=>{const r=e.getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom}};
function setFocus(el,quiet){const r=layer();$$('.fo',r).forEach(e=>e.classList.remove('fo'));el.classList.add('fo');el.focus({preventScroll:true});
  const k=keyOf(el);if(r.classList.contains('over'))S.ofk=k;else S.fk=k;mem[grp(el).dataset.g]=el.dataset.k;show(el,quiet);
  if(el.dataset.c)light(el.dataset.c);else if(el.dataset.lit)light(cur());onFocus(el)}
// Keep the focused thing at a steady spot: sections settle near the top, rows slide under the start edge.
function show(el,quiet){const how=quiet?'instant':'smooth';let sc=el.closest('.sr');if(sc){const s=sc.getBoundingClientRect(),e=el.getBoundingClientRect();sc.scrollTo({left:sc.scrollLeft+(e.left-s.left)/Z-(+sc.dataset.pad||48),behavior:how})}
  sc=el.closest('.sc');if(!sc)return;const s=sc.getBoundingClientRect(),sec=el.closest('[data-sec]'),e=el.getBoundingClientRect();let t=sec?.getBoundingClientRect();
  if(!sec){return sc.scrollTo({top:e.top<s.top?0:sc.scrollTop+Math.max(0,(e.bottom-s.bottom)/Z+40),behavior:how})}
  const pad=+(sc.dataset.top||24);if(t.height>s.height*.9||sec.dataset.sec==='each')sc.scrollTo({top:sc.scrollTop+((e.top+e.bottom)/2-(s.top+s.bottom)/2)/Z,behavior:how});
  else sc.scrollTo({top:sec.dataset.sec==='top'?0:sc.scrollTop+(t.top-s.top)/Z-pad,behavior:how})}
