// PROTOTYPE. Sample library. Books are real public domain titles with invented lengths; everything else is invented.
const LIB={
  moby:   {k:'book',t:'Moby-Dick',by:'Herman Melville',r:1.5,h:21.23,p:.31,ch:[42,135,'The Whiteness of the Whale',512,1660]},
  middle: {k:'book',t:'Middlemarch',by:'George Eliot',r:1.5,h:32.6,p:.74,ch:[63,86,'Two Temptations',340,1510]},
  time:   {k:'book',t:'The Time Machine',by:'H. G. Wells',r:1.5,h:3.4,p:0,ch:[1,16,'Introduction',0,1240]},
  garden: {k:'book',t:'The Secret Garden',by:'Frances Hodgson Burnett',r:1.5,h:8.1,p:0,ch:[1,27,'There Is No One Left',0,980]},
  frank:  {k:'book',t:'Frankenstein',by:'Mary Shelley',r:1.5,h:8.6,p:.12,ch:[3,24,'Chapter 3',420,1400]},
  hound:  {k:'book',t:'The Hound of the Baskervilles',by:'Arthur Conan Doyle',r:1,h:6.2,p:.9,ch:[14,15,'The Hound of the Baskervilles',900,1500],series:'Sherlock Holmes',next:'valley'},
  valley: {k:'book',t:'The Valley of Fear',by:'Arthur Conan Doyle',r:1.5,h:6.6,p:0,ch:[1,14,'The Warning',0,1310],series:'Sherlock Holmes'},
  nightday:{k:'book',t:'Night and Day',by:'Virginia Woolf',r:1.5,h:17.2,p:0,ch:[1,34,'Chapter 1',0,1800]},
  bridge: {k:'album',t:'Sudden Shower',by:'Itō Quartet',r:1,y:2021,tr:[3,9,'',134,372]},
  fruit:  {k:'album',t:'Pomegranate',by:'Marisol Vane',r:1,y:2018,tr:[1,12,'',0,244]},
  halogen:{k:'album',t:'Halogen',by:'Night Tram',r:1,y:2024,tr:[1,10,'',0,201]},
  mono:   {k:'album',t:'Late Portrait',by:'Aman Trio',r:1,y:1997,tr:[1,7,'',0,511]},
  white:  {k:'album',t:'Small Rooms',by:'Solveig Hart',r:1,y:2020,tr:[1,8,'',0,188]},
  baker:  {k:'episode',a:'hours',t:'The baker who starts at two',by:'Small Hours',r:1,d:'22 December',pos:1104,len:2820},
  worms:  {k:'episode',a:'soil',t:'What earthworms know about your lawn',by:'The Soil Report',r:1,d:'21 December',pos:0,len:2280},
  pirate: {k:'episode',a:'wave',t:'Pirate radio and the North Sea forts',by:'Long Wave',r:1,d:'19 December',pos:0,len:3720},
  nurse:  {k:'episode',a:'hours',t:'Ward 9, half past four',by:'Small Hours',r:1,d:'15 December',pos:760,len:2640},
  light:  {k:'episode',a:'wave',t:'The night shift at the last manned lighthouse',by:'Long Wave',r:1,d:'12 December',pos:0,len:3180},
};
const TR={bridge:[['Cloud Over Atake',251],['The Boatman',318],['Evening at Shin-Ōhashi',372],['Umbrellas',204],['Crossing',287],['Night Ferry',412],['Wet Cedar',233],['First Lamp',198],['The Far Bank',465]],
 fruit:[['Orchard Wall',244],['Red Husk',201],['Six Seeds',318],['Wasps',156],['Marisol',290],['Ladder',233],['Sugar Water',188],['Bruise',264],['Late Fruit',305],['Baskets',172],['October',341],['Rind',129]],
 halogen:[['Platform',188],['Sodium Light',254],['Night Bus Home',311],['Relay',176],['Slow Doors',243],['Last Carriage',201],['Terminus',367],['Blue Hour',220],['Depot',198],['All Change',402]],
 mono:[['Sitting One',433],['For Edmond',511],['Charcoal',298],['Sitting Two',377],['Frame',240],['Unfinished Hand',462],['Varnish',315]],
 white:[['Hallway',145],['Kettle',203],['Upstairs',231],['Windowsill',188],['Coats',164],['Lamp Left On',277],['Quiet Car',219],['Door',302]]};
const CH={moby:['Midnight, Forecastle','Moby Dick','The Whiteness of the Whale','Hark!','The Chart','The Affidavit','Surmises','The Mat-Maker','The First Lowering'],
 time:['Introduction','The Machine','The Time Traveller Returns','Time Travelling','In the Golden Age','The Sunset of Mankind','A Sudden Shock','Explanation'],
 hound:['Death on the Moor','Fixing the Nets','The Hound of the Baskervilles','A Retrospection'],
 valley:['The Warning','Sherlock Holmes Discourses','The Tragedy of Birlstone','Darkness'],garden:['There Is No One Left','Mistress Mary Quite Contrary','Across the Moor','Martha']};
const CH0={moby:40,time:1,hound:12,valley:1,garden:1};
const chapters=id=>{const c=LIB[id].ch,a=CH[id],s=a?CH0[id]:Math.max(1,c[0]-2);return(a||Array.from({length:Math.min(7,c[1]-s+1)},(_,i)=>s+i===c[0]?c[2]:'Chapter '+(s+i))).map((t,i)=>[s+i,t])};
const LISTS=[{t:'Sunday, slowly',n:42,c:['fruit','bridge','white']},{t:'Night drive',n:118,c:['halogen','bridge','mono']}];
const BOOKS=['moby','hound','time','middle','garden','frank','valley','nightday'],ALBUMS=['bridge','halogen','fruit','mono','white'],SHOWS=['baker','worms','pirate'],EPS=['worms','pirate','light'],ADDED=['garden','halogen','nightday','mono','valley','white'];
const cover=(bg,shape,t,by,ink)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="${bg}"/>${shape}<g fill="${ink}" font-family="Georgia,serif" text-anchor="middle">${t.map((l,i)=>`<text x="200" y="${96+i*62}" font-size="58">${l}</text>`).join('')}<text x="200" y="560" font-size="24">${by}</text></g></svg>`);
ART.valley=cover('#6b7d3a','<path d="M0 330 130 210 210 300 300 190 400 310V600H0z" fill="#3d4f2b"/><path d="M0 430 160 330 400 460V600H0z" fill="#d9a441"/><path d="M180 600 214 392 228 392 260 600z" fill="#f3e3b8"/>',['The Valley','of Fear'],'Arthur Conan Doyle','#fbf4dd');
ART.nightday=cover('#f1c9b8','<circle cx="200" cy="350" r="130" fill="#e4572e"/><path d="M200 220a130 130 0 0 0 0 260z" fill="#2b2d5b"/>',['Night','and Day'],'Virginia Woolf','#2b2d5b');
const art=id=>LIB[id]?.a||id,src=id=>ART[art(id)];

// More titles, so the library is long enough to test jumping by letter. Drawn covers; albums are invented.
{const HUE=['#27465f','#7a2f3a','#d8b25a','#3f6b52','#b8573a','#4b3b6e','#c9cfc4','#1f1f24','#8fa9b8','#a23b5c'],INK=['#f3ead6','#f6e2d5','#2a2115','#eef2df','#fff1e2','#efe6ff','#23302a','#e8e2d2','#142530','#ffe9ef'];
const wrap=t=>t.split(' ').reduce((a,w)=>{const l=a.length-1;if(a[l]!=null&&(a[l]+' '+w).length<=11)a[l]+=' '+w;else a.push(w);return a},[]);
[['Persuasion','Jane Austen',8.3],['Emma','Jane Austen',16.1],['Dracula','Bram Stoker',15.6],['Jane Eyre','Charlotte Brontë',19.2],['Walden','Henry David Thoreau',11.8],['Kim','Rudyard Kipling',10.9],['Villette','Charlotte Brontë',19.8],['Bleak House','Charles Dickens',35.1],['Great Expectations','Charles Dickens',18.5],['Hard Times','Charles Dickens',10.4],['Cranford','Elizabeth Gaskell',6.5],['Nostromo','Joseph Conrad',16.2],['Lord Jim','Joseph Conrad',13.4],['Dubliners','James Joyce',7.1],['Evelina','Frances Burney',14.2],['Ivanhoe','Walter Scott',18.4],['Orlando','Virginia Woolf',8.9],['Utopia','Thomas More',4.6],['Wives and Daughters','Elizabeth Gaskell',25.4],['The Moonstone','Wilkie Collins',18.7],['The Warden','Anthony Trollope',7.5],['The Wind in the Willows','Kenneth Grahame',6.2]].forEach(([t,by,h],n)=>{const id='xb'+n,c=n*7%10;
 LIB[id]={k:'book',t,by,r:n%5===2?1:1.5,h,p:0,ch:[1,20+n,'Chapter 1',0,1500]};const H=LIB[id].r===1?400:600,L=wrap(t);
 ART[id]='data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="${H}"><rect width="400" height="${H}" fill="${HUE[c]}"/>${n%3?`<circle cx="${120+n*37%200}" cy="${H*.72}" r="${90+n*13%60}" fill="${INK[c]}" opacity=".28"/>`:`<path d="M0 ${H*.75} 400 ${H*.5}V${H}H0z" fill="${INK[c]}" opacity=".28"/>`}<g fill="${INK[c]}" font-family="Georgia,serif">${L.map((l,i)=>`<text x="32" y="${90+i*58}" font-size="52">${l}</text>`).join('')}<text x="32" y="${H-34}" font-size="23">${by}</text></g></svg>`);BOOKS.push(id)});
[['Afterglow','Night Tram'],['Barley','The Low Fields'],['Cold Harbour','Ines Okafor'],['Dovetail','Aman Trio'],['Every Other Sunday','Marisol Vane'],['Fathom','Ines Okafor'],['Glasshouse','Pale Kites'],['Inland','The Low Fields'],['Juniper','Solveig Hart'],['Kerosene','Pale Kites'],['Lantern Year','Itō Quartet'],['Nocturnes for Two','Aman Trio'],['Overpass','Night Tram'],['Quarry','Ines Okafor'],['Ravel at Home','Aman Trio'],['Tidewrack','Solveig Hart'],['Vermilion','Marisol Vane'],['Weatherproof','Pale Kites']].forEach(([t,by],n)=>{const id='xa'+n,c=(n*3+4)%10,d=(c+3)%10;
 LIB[id]={k:'album',t,by,r:1,y:1990+n*2,tr:[1,6,'',0,200]};TR[id]=['First Light','Halfway','Long Room','Stay a While','Return','Coda'].map((x,i)=>[x,170+(n*31+i*47)%190]);
 ART[id]='data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="${HUE[c]}"/>${[0,1,2,3].map(i=>n%2?`<circle cx="200" cy="200" r="${170-i*42}" fill="${i%2?HUE[c]:HUE[d]}"/>`:`<rect x="${i*100}" y="${(n*40+i*70)%240}" width="100" height="400" fill="${HUE[(d+i)%10]}"/>`).join('')}</svg>`);ALBUMS.push(id)})}

// Search: everything both servers could return, scored so that no Medium is favoured.
const INDEX=(()=>{const o=[],seen={};for(const[id,i]of Object.entries(LIB)){
  if(i.k==='book'){o.push({w:3,k:'book',t:i.t,s:i.by,ty:'Book',id});if(!seen[i.by])seen[i.by]=o.push({w:3.1,k:'book',t:i.by,s:'',ty:'Author',id,who:1});if(i.series&&!seen[i.series])seen[i.series]=o.push({w:2.9,k:'book',t:i.series,s:'',ty:'Series',id})}
  if(i.k==='album'){o.push({w:3,k:'album',t:i.t,s:i.by,ty:'Album',id});if(!seen[i.by])seen[i.by]=o.push({w:3.1,k:'album',t:i.by,s:'',ty:'Artist',id,who:1});TR[id].forEach(([t],n)=>o.push({w:2,k:'album',t,s:i.by,ty:'Track',id,n:n+1}))}
  if(i.k==='episode'){o.push({w:2.2,k:'episode',t:i.t,s:i.by,ty:'Episode',id});if(!seen[i.by])seen[i.by]=o.push({w:3.1,k:'episode',t:i.by,s:'',ty:'Show',id})}}
  LISTS.forEach(l=>o.push({w:2.5,k:'album',t:l.t,s:l.n+' Tracks',ty:'Playlist',id:l.c[0]}));return o})();
function find(q){q=q.trim().toLowerCase();if(!q)return[];return INDEX.map(x=>{const t=x.t.toLowerCase(),s=x.s.toLowerCase(),m=t===q?6:t.startsWith(q)?4:(' '+t).includes(' '+q)?3:(' '+s).includes(' '+q)?1.2:t.includes(q)&&q.length>2?.8:0;return{...x,score:m?m+x.w:0}}).filter(x=>x.score).sort((a,b)=>b.score-a.score)}
