import {useRouter,useFocusEffect} from 'expo-router';
export {useFocusEffect};
export const useGo=()=>{const r=useRouter();return{push:(n,p)=>r.push(n==='item'?`/item/${p.id}`:`/${n}`),back:()=>r.back()}};
