globalThis.__sf=1;const oe=console.error;console.error=(...a)=>{console.log('SFNAV CERR '+a.map(x=>x?.stack||String(x)).join(' ').slice(0,900));oe(...a)};
// PROTOTYPE. The same screens for both navigation libraries. Every focus and press is logged, so a script can read where focus went.
import React,{createContext,useContext,useEffect,useRef,useState,useCallback} from 'react';
import {Animated,FlatList,Image,Pressable,ScrollView,StyleSheet,Text,TVFocusGuideView,View} from 'react-native';
import {ART} from './art';
import {useGo,useFocusEffect} from './nav';
export const log=(...a)=>console.log('SFNAV '+a.join(' '));
// Memory: off relies on Android and the library; on puts focus back ourselves when a screen returns.
export const MODE={mem:false,subs:new Set()};
const Ctx=createContext(null);
let setBg=()=>{};
function Backdrop(){const[a,setA]=useState(0),[b,setB]=useState(0),o=useRef(new Animated.Value(1)).current,t=useRef();
  useEffect(()=>{setBg=i=>{clearTimeout(t.current);t.current=setTimeout(()=>{setA(x=>{setB(x);return i});o.setValue(0);Animated.timing(o,{toValue:1,duration:800,useNativeDriver:true}).start()},140)}},[]);
  return <View style={StyleSheet.absoluteFill} pointerEvents="none"><Image source={ART[b].g} style={s.bg} resizeMode="stretch" fadeDuration={0}/><Animated.Image source={ART[a].g} style={[s.bg,{opacity:o}]} resizeMode="stretch" fadeDuration={0}/></View>}
export function Screen({name,children,clear}){const last=useRef(null),refs=useRef({}),seen=useRef(false);
  useFocusEffect(useCallback(()=>{log('screen',name);if(MODE.mem&&seen.current&&last.current){const id=last.current;const t=setTimeout(()=>{const r=refs.current[id];log('restore',id,r?'found':'gone');r?.requestTVFocus?.()},0);return()=>clearTimeout(t)}seen.current=true},[name]));
  return <Ctx.Provider value={{name,last,refs}}><View style={[s.fill,!clear&&s.dark]}>{!clear&&<Backdrop/>}{children}</View></Ctx.Provider>}
export function Btn({id,label,onPress,first,art,h=132,style}){const c=useContext(Ctx),k=c.name+':'+id,[f,setF]=useState(false);
  return <Pressable ref={r=>{if(r)c.refs.current[k]=r;else delete c.refs.current[k]}} hasTVPreferredFocus={!!first} accessibilityLabel={label}
    onFocus={()=>{setF(true);c.last.current=k;if(art!=null)setBg(art);log('focus',k)}} onBlur={()=>setF(false)} onPress={()=>{log('press',k);onPress?.()}}
    style={[art!=null?s.card:s.btn,f&&(art!=null?{transform:[{scale:1.06}]}:s.on),style]}>
    {art!=null?<><Image source={ART[art].c} fadeDuration={0} style={[{height:h,width:h*ART[art].r,borderRadius:3},f&&s.ring]}/><Text numberOfLines={2} style={s.t}>{label}</Text></>:<Text style={[s.t,f&&{color:'#10202a'}]}>{label}</Text>}</Pressable>}
const Row=({n,go})=><View><Text style={s.h}>Row {n}</Text><TVFocusGuideView autoFocus><FlatList horizontal data={Array.from({length:14},(_,i)=>i)} keyExtractor={String} showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:20,paddingHorizontal:48,paddingVertical:12}} renderItem={({item:i})=><Btn id={`r${n}c${i}`} label={`Title ${n}-${i}`} art={(n*3+i)%8} first={n===0&&i===0} onPress={()=>go.push('item',{id:n*100+i})}/>}/></TVFocusGuideView></View>;
export function Home(){const go=useGo();log('render home');return <Screen name="home"><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{paddingBottom:120,paddingTop:70}}>{[0,1,2,3,4].map(n=><Row key={n} n={n} go={go}/>)}</ScrollView></Screen>}
const MANY=Array.from({length:3000},(_,i)=>i);
export function Library(){const go=useGo();return <Screen name="library"><FlatList data={MANY} numColumns={6} keyExtractor={String} contentContainerStyle={{paddingTop:80,paddingHorizontal:40}} columnWrapperStyle={{gap:16,height:196}} getItemLayout={(_,i)=>({length:196,offset:196*i,index:i})} renderItem={({item:i})=><Btn id={'g'+i} label={'Album '+i} art={i%8} h={124} style={{width:132}} onPress={()=>go.push('item',{id:i})}/>}/></Screen>}
export function Item({id}){const go=useGo();return <Screen name={'item'+id}><View style={s.page}><View style={{width:280,gap:12}}><Image source={ART[id%8].c} style={{height:200,width:200*ART[id%8].r}}/><Text style={s.h1}>Album {id}</Text><Btn id="play" label="Play" first onPress={()=>go.push('player')}/><Btn id="artist" label="Go to artist" onPress={()=>go.push('item',{id:+id+1000})}/></View>
  <TVFocusGuideView autoFocus style={{flex:1}}><FlatList data={MANY.slice(0,40)} keyExtractor={String} renderItem={({item:i})=><Btn id={'t'+i} label={`${i+1}   Track ${i+1}`} onPress={()=>go.push('player')}/>}/></TVFocusGuideView></View></Screen>}
export function Player(){const go=useGo(),[on,setOn]=useState(true);return <Screen name="player"><View style={[s.page,{alignItems:'center'}]}><Image source={ART[0].c} style={{height:380,width:380*ART[0].r}}/><View style={{gap:20}}><Text style={s.h1}>Moby-Dick</Text><View style={{flexDirection:'row',gap:12}}><Btn id="back" label="Back 15"/><Btn id="toggle" label={on?'Pause':'Play'} first onPress={()=>setOn(!on)}/><Btn id="fwd" label="On 30"/></View><View style={{flexDirection:'row',gap:12}}><Btn id="speed" label="1.2×"/><Btn id="list" label="Chapters" onPress={()=>go.push('panel')}/></View></View></View></Screen>}
export function Panel(){const go=useGo();return <Screen name="panel" clear><View style={s.panel}><FlatList data={MANY.slice(0,30)} initialNumToRender={20} keyExtractor={String} renderItem={({item:i})=><Btn id={'ch'+i} label={`Chapter ${i+1}`} first={i===4} onPress={()=>go.back()}/>}/></View></Screen>}
export function Tabbar({names,active,onPick}){const[,tick]=useState(0);return <View style={s.tabs}><Ctx.Provider value={tabCtx}>{names.map(n=><Btn key={n} id={n} label={n+(n===active?' •':'')} onPress={()=>onPick(n)}/>)}<Btn id="mem" label={'Memory '+(MODE.mem?'on':'off')} onPress={()=>{MODE.mem=!MODE.mem;log('mem',MODE.mem);tick(x=>x+1)}}/></Ctx.Provider></View>}
const tabCtx={name:'tabs',last:{current:null},refs:{current:{}}};
const s=StyleSheet.create({fill:{flex:1},dark:{backgroundColor:'#101820'},bg:{position:'absolute',width:'100%',height:'100%'},card:{maxWidth:150},btn:{paddingHorizontal:18,paddingVertical:12,borderRadius:22,backgroundColor:'#0003',alignSelf:'flex-start'},on:{backgroundColor:'#eef6fa'},ring:{outlineWidth:4,outlineColor:'#eef6fa',outlineStyle:'solid',outlineOffset:3},
  t:{color:'#eef6fa',fontSize:15,marginTop:4},h:{color:'#eef6fa',fontSize:22,paddingHorizontal:48,paddingTop:16},h1:{color:'#eef6fa',fontSize:34},page:{flex:1,flexDirection:'row',gap:40,padding:48},panel:{position:'absolute',right:0,top:0,bottom:0,width:440,backgroundColor:'#101820',padding:30},tabs:{position:'absolute',top:16,left:36,right:36,flexDirection:'row',gap:8,zIndex:5}});
