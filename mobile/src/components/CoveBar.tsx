import React from "react";
import {Platform, Pressable, StyleSheet, Text, View} from "react-native";
import {router} from "expo-router";
import * as Haptics from "expo-haptics";
import CoveMark from "./CoveMark";
import {Glass, Icon, usePalette} from "./Primitives";

// Cove is always one tap away: a glass bar that rides above the tab bar
// (iOS bottom accessory, like Music's mini player).
export function CoveBar({compact=false}:{compact?:boolean}) {
  const p=usePalette();
  const open=(camera=false)=>{void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);router.push(camera?{pathname:"/ai",params:{start:"camera"}}:"/ai")};
  if(compact)return <Pressable accessibilityRole="button" accessibilityLabel="Ask Cove" onPress={()=>open()} style={styles.compact}>
    <CoveMark size={22}/><Text style={[styles.title,{color:p.text}]}>Cove</Text>
  </Pressable>;
  return <View style={styles.row}>
    <Pressable accessibilityRole="button" accessibilityLabel="Ask Cove" onPress={()=>open()} style={styles.main}>
      <CoveMark size={30}/>
      <View style={{flex:1}}>
        <Text style={[styles.title,{color:p.text}]}>Ask Cove</Text>
        <Text numberOfLines={1} style={[styles.detail,{color:p.muted}]}>Plan calls, draft a text, read a card</Text>
      </View>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="Photograph contact details for Cove" hitSlop={8} onPress={()=>open(true)} style={styles.side}>
      <Icon ios="camera.fill" android="photo_camera" size={19} color={p.text}/>
    </Pressable>
  </View>;
}

// Android has no tab bar accessory, so Cove floats as a glass capsule instead.
export function FloatingCoveBar() {
  if(Platform.OS!=="android")return null;
  return <View pointerEvents="box-none" style={styles.floatWrap}>
    <Glass style={styles.float}><CoveBar/></Glass>
  </View>;
}

const styles=StyleSheet.create({
  row:{flex:1,flexDirection:"row",alignItems:"center",paddingHorizontal:14,gap:10},
  main:{flex:1,flexDirection:"row",alignItems:"center",gap:11,minHeight:48},
  compact:{flexDirection:"row",alignItems:"center",gap:8,paddingHorizontal:12,minHeight:40},
  side:{width:36,height:36,borderRadius:18,alignItems:"center",justifyContent:"center"},
  title:{fontSize:15,fontWeight:"600",letterSpacing:-.2},
  detail:{fontSize:12.5,marginTop:1},
  floatWrap:{position:"absolute",left:12,right:12,bottom:92},
  float:{borderRadius:999,minHeight:56,justifyContent:"center",shadowColor:"#000",shadowOpacity:.18,shadowRadius:16,shadowOffset:{width:0,height:6},elevation:8},
});
