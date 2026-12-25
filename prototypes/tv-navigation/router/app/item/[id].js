import {useLocalSearchParams} from 'expo-router';import {Item} from '../../kit';
export default()=>{const {id}=useLocalSearchParams();return <Item id={+id}/>};
