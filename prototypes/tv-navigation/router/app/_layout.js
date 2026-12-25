import {Stack} from 'expo-router';import {log} from '../kit';import {Text} from 'react-native';
export function ErrorBoundary({error}){log('ERROR',error?.message,(error?.stack||'').slice(0,600));return <Text>{String(error)}</Text>}
export default()=>{log('rootlayout');return <Stack screenOptions={{headerShown:false,animation:'fade'}}><Stack.Screen name="(tabs)"/><Stack.Screen name="panel" options={{presentation:'transparentModal'}}/></Stack>};
