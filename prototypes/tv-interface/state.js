// PROTOTYPE. The one player, following the rules settled in the "Playback model" ticket (issue 2). In memory only.
const fresh=()=>({medium:'book',playing:true,place:{book:'moby',album:'bridge',episode:'baker'},parked:['album','episode'],
  upNext:['worms','pirate'],recent:[{id:'halogen',n:6,when:'Yesterday'},{id:'mono',n:2,when:'Sunday'},{id:'white',n:4,when:'12 December'}],ended:null,notice:null});
const S={variant:'A',device:'phone',theme:'light',screen:'home',lib:'book',sheet:null,q:'',filter:'all',look:null,...fresh()};
const start=structuredClone(LIB);
const cur=()=>S.medium&&S.place[S.medium],parkedIds=()=>S.parked.map(m=>S.place[m]);
const setTrack=(id,n,pos=0)=>{const x=TR[id][n-1];LIB[id].tr=[n,TR[id].length,x[0],pos,x[1]]};
Object.keys(TR).forEach(id=>setTrack(id,LIB[id].tr[0],LIB[id].tr[3]));setTrack('bridge',3,134);
function leave(){ // set the current Medium aside before another one plays
  if(S.medium&&!S.ended){S.parked=[S.medium,...S.parked.filter(m=>m!==S.medium)]}else if(S.ended)delete S.place[S.medium];S.ended=null}
function play(id,n){const k=LIB[id].k,old=S.place[k];S.notice=null;S.look=null;S.sheet=null;
  if(k!==S.medium){leave()}else if(S.ended){S.ended=null}
  if(k==='album'&&old&&old!==id){const q={id:old,n:LIB[old].tr[0],when:'Just now'};S.recent=[q,...S.recent.filter(r=>r.id!==id&&r.id!==old)];S.notice={ty:'undo',t:'Queue replaced',b:'Undo',old,pos:LIB[old].tr[3]};}
  if(k==='album'&&old!==id)setTrack(id,n||1);else if(n&&k==='album')setTrack(id,n);
  if(k==='book'&&LIB[id].p>=1){LIB[id].p=0;LIB[id].ch[3]=0}
  S.upNext=S.upNext.filter(e=>e!==id);S.place[k]=id;S.medium=k;S.parked=S.parked.filter(m=>m!==k);S.playing=true}
const restore=i=>{const r=S.recent[i];S.recent.splice(i,1);play(r.id,r.n)};
const dismiss=m=>{S.parked=S.parked.filter(x=>x!==m);S.look=null;S.notice={ty:'info',t:m==='album'?'Put away. It stays in Recent Queues':'Put away. Its position is kept'};if(m==='album'){S.recent.unshift({id:S.place[m],n:LIB[S.place[m]].tr[0],when:'Just now'})}};
const offers=()=>{const i=LIB[S.ended],o=[];if(i?.next)o.push({id:i.next,why:`Next in ${i.series}`});return[...o,...parkedIds().map(id=>({id,why:status(id)}))]};
const M={
  end(){const id=cur();if(!id||S.ended)return;S.look=null;S.sheet=null;const i=LIB[id];
    if(i.k==='episode'){i.pos=i.len;if(S.upNext.length){play(S.upNext[0]);S.notice={ty:'info',t:'Playing from Up Next'};return}}
    if(i.k==='book'){i.p=1;i.ch[3]=i.ch[4]}else if(i.k==='album'){setTrack(id,TR[id].length);i.tr[3]=i.tr[4]}
    S.ended=id;S.playing=false;S.notice=null},
  jump(){const id=cur();if(!id||S.ended)return;const v=view(id),f=v.i.ch||v.i.tr,to=Math.min(v.len-30,v.pos+358);S.playing=false;S.notice={ty:'jump',t:`Moved on to ${mmss(to)} from your laptop`,b:`Back to ${mmss(v.pos)}`,pos:v.pos,id};if(f)f[3]=to;else v.i.pos=to},
  sleep(){S.playing=false;S.notice=null},
  empty(){Object.assign(S,{side:false,medium:null,playing:false,place:{},parked:[],upNext:[],recent:[],ended:null,notice:null,look:null,sheet:null})},
  reset(){for(const k in start)Object.assign(LIB[k],structuredClone(start[k]));Object.keys(TR).forEach(id=>setTrack(id,1));setTrack('bridge',3,134);Object.assign(S,fresh(),{look:null,sheet:null})}};
function answer(){const n=S.notice;S.notice=null;if(n?.ty==='undo'){const gone=S.place.album;play(n.old,S.recent.find(r=>r.id===n.old)?.n);LIB[n.old].tr[3]=n.pos;S.notice=null;S.recent=S.recent.filter(r=>r.id!==n.old&&r.id!==gone)}if(n?.ty==='jump'){const i=LIB[n.id],f=i.ch||i.tr;if(n.ch)i.ch=n.ch;else if(f)f[3]=n.pos;else i.pos=n.pos}}

const mmss=s=>{s=Math.max(0,Math.round(s));const h=s/3600|0,m=(s%3600)/60|0,x=String(s%60).padStart(2,'0');return h?`${h}:${String(m).padStart(2,'0')}:${x}`:`${m}:${x}`};
const hm=h=>{const H=Math.floor(h),x=Math.round((h-H)*60);return H?`${H} h ${x} min`:`${x} min`};
// One view model for the player, whichever Medium it holds.
function view(id){const i=LIB[id];
  if(i.k==='book'){const[c,of,ct,pos,len]=i.ch;return{id,i,k:i.k,title:i.t,by:i.by,sub:`Chapter ${c}${/^Chapter/.test(ct)?'':', '+ct}`,pos,len,left:hm(i.h*(1-i.p))+' left',back:15,fwd:30,list:'Chapters',tools:[['1.2×','speed'],['Sleep timer','moon'],['Bookmark','mark'],['Chapters','list']]}}
  if(i.k==='album'){const[n,of,tt,pos,len]=i.tr;return{id,i,k:i.k,title:tt,by:i.by,sub:`${i.by}, ${i.t}`,pos,len,left:of-n?`${of-n} more in Queue`:'Last in Queue',list:'Queue',tools:[['Favourite','heart'],['Sleep timer','moon'],['Lyrics','text'],['Queue','list']]}}
  return{id,i,k:i.k,title:i.t,by:i.by,sub:i.by,pos:i.pos,len:i.len,left:hm((i.len-i.pos)/3600)+' left',back:15,fwd:30,list:'Up Next',tools:[['1.4×','speed'],['Sleep timer','moon'],['Show notes','text'],['Up Next','list']]}}
const status=id=>{const i=LIB[id],v=view(id);return i.k==='book'?(i.p>=1?'Finished':i.p?`Chapter ${i.ch[0]}, ${v.left}`:hm(i.h)):i.k==='album'?`Track ${i.tr[0]} of ${i.tr[1]}`:i.pos>=i.len?'Finished':i.pos?v.left:hm(i.len/3600)};
