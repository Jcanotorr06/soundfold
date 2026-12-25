// PROTOTYPE. Drives one test app on the TV with remote presses and prints where focus went. node run.mjs <serial> <router|reactnav> [scenario...]
import {execFile} from 'child_process';import {promisify} from 'util';const x=promisify(execFile);
const [serial,app,...only]=process.argv.slice(2),ADB='C:/Android/Sdk/platform-tools/adb.exe',pkg='dev.soundfold.nav.'+app;
const sh=async c=>(await x(ADB,['-s',serial,'shell',c],{maxBuffer:3e7})).stdout,wait=ms=>new Promise(r=>setTimeout(r,ms));
const K={u:19,d:20,l:21,r:22,o:23,b:4};
// Capital M: go up to the tabs and turn memory on is done with the start sequence below
const plan={ panel_then_key:['o','o','d','o','b','u','o'], fast_grid:['TABLIB','d'.repeat(30)], // steps in words the script understands
 start:[], row_then_back:['dd','rrr','o','b'], nested:['d','rr','o','r','dd','o','b','b'], nested_deeper:['d','rr','o','d','o','d','o','b','b','b'],
 player_panel_choose:['o','o','d','o','d','o'], player_panel_back:['o','o','d','o','dd','b'], tabs:['dd','rr','uuu','TABLIB','ddd','rr','TABHOME','d'], grid_far:['TABLIB','d'.repeat(20),'rr','o','b'], double_ok:['o','b']};
const T0=Date.now();
async function keys(s){const c=[...s].map(k=>`input keyevent ${K[k]}`).join('; sleep 0.25; ');await sh(c)}
async function go(name,mem){await sh(`am force-stop ${pkg}`);const mark=(await sh('date +"%m-%d %H:%M:%S.000"')).trim();await sh(`am start -W -n ${pkg}/.MainActivity`);
 const log=async()=>(await sh(`logcat -d -v raw -T '${mark}' -s ReactNativeJS:*`)).split('\n').map(l=>l.trim().replace(/^'|'$/g,'')).filter(l=>l.includes('SFNAV')&&!l.includes('tabbar')&&!l.includes('layout')&&!l.includes('render home')).map(l=>l.replace(/.*SFNAV /,''));
 for(let i=0;i<30&&!(await log()).some(l=>l.startsWith('focus'));i++)await wait(400);await wait(700);
 if(mem){await keys('u');const l=await log();let n=0;while(!(await log()).slice(-3).some(q=>q==='focus tabs:mem')&&n++<5)await keys('r');await keys('o');await wait(300);await keys('d');let k=0;while(!(await log()).at(-1).includes('r0c0')&&k++<6)await keys('l')}
 let seen=(await log()).length;const out=[`start: ${(await log()).filter(l=>l.startsWith('focus')).at(-1)}`];
 for(const s of plan[name]){if(s==='TABLIB'||s==='TABHOME'){const want=s==='TABLIB'?'library':'index';let n=0;while(!(await log()).at(-1)?.startsWith('focus tabs')&&n++<9)await keys('u');n=0;while(!(await log()).at(-1)?.includes('tabs:'+want)&&n++<4)await keys(want==='library'?'r':'l');await keys('o')}else await keys(s);
  await wait('ob'.includes(s)||s.startsWith('TAB')?1100:350);const l=await log(),fresh=l.slice(seen);seen=l.length;out.push(`${s.length>6&&!s.startsWith('TAB')?s[0]+'×'+s.length:s}: ${fresh.length>6?'… ':''}${fresh.slice(-6).join(' | ')||'(nothing)'}`)}
 console.log(`\n## ${app} ${name} memory ${mem?'on':'off'}\n`+out.join('\n'))}
const names=only.length?only:Object.keys(plan);for(const n of names)for(const m of ['start','double_ok','panel_then_key','fast_grid'].includes(n)?[0]:[0,1])try{await go(n,m)}catch(e){console.log(n,'FAIL',e.message.slice(0,300))}
await sh(`am force-stop ${pkg}`);console.log('took',((Date.now()-T0)/1000).toFixed(0),'s');
