import {useNavigation,useFocusEffect} from '@react-navigation/native';
export {useFocusEffect};
export const useGo=()=>{const n=useNavigation();return{push:(k,p)=>n.push?n.push(k,p):n.getParent().push(k,p),back:()=>n.goBack()}};
