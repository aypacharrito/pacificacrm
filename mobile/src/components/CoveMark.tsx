import React from "react";
import {View} from "react-native";
import {Icon} from "./Primitives";

// Cove's mark on the phone: the blue bay tile with a calm wave (matches the CRM's mark).
export default function CoveMark({size=28}:{size?:number}) {
  return <View style={{width:size,height:size,borderRadius:size*.3,borderCurve:"continuous",backgroundColor:"#2F8CFF",alignItems:"center",justifyContent:"center",overflow:"hidden",
    shadowColor:"#0A3CA0",shadowOpacity:.35,shadowRadius:4,shadowOffset:{width:0,height:1}}}>
    <View style={{position:"absolute",top:-size*.3,left:-size*.2,width:size*1.1,height:size*.9,borderRadius:size,backgroundColor:"rgba(127,216,255,0.55)"}}/>
    <View style={{position:"absolute",bottom:-size*.35,right:-size*.3,width:size,height:size*.8,borderRadius:size,backgroundColor:"rgba(27,63,166,0.6)"}}/>
    <Icon ios="water.waves" android="waves" size={size*.6} color="#FFFFFF" weight="bold"/>
  </View>;
}
