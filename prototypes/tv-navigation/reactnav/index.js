import {registerRootComponent} from 'expo';import React from 'react';import {NavigationContainer} from '@react-navigation/native';import {createNativeStackNavigator} from '@react-navigation/native-stack';import {createBottomTabNavigator} from '@react-navigation/bottom-tabs';
import {Home,Library,Item,Player,Panel,Tabbar} from './kit';
const St=createNativeStackNavigator(),Tb=createBottomTabNavigator();
const Tabs=()=><Tb.Navigator screenOptions={{headerShown:false,tabBarPosition:'top'}} tabBar={p=><Tabbar names={['index','library']} active={p.state.routes[p.state.index].name} onPick={n=>p.navigation.navigate(n)}/>}><Tb.Screen name="index" component={Home}/><Tb.Screen name="library" component={Library}/></Tb.Navigator>;
const ItemR=({route})=><Item id={route.params.id}/>;
registerRootComponent(()=><NavigationContainer><St.Navigator screenOptions={{headerShown:false,animation:'fade'}}><St.Screen name="main" component={Tabs}/><St.Screen name="item" component={ItemR}/><St.Screen name="player" component={Player}/><St.Screen name="panel" component={Panel} options={{presentation:'transparentModal'}}/></St.Navigator></NavigationContainer>);
