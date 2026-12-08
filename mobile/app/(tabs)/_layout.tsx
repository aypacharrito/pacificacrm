import React from "react";
import {DynamicColorIOS, Platform, View} from "react-native";
import {NativeTabs} from "expo-router/unstable-native-tabs";
import {usePalette} from "../../src/components/Primitives";
import {CoveBar, FloatingCoveBar} from "../../src/components/CoveBar";
import {useWorkspace} from "../../src/state/WorkspaceProvider";

function Accessory() {
  const placement=NativeTabs.BottomAccessory.usePlacement();
  return <CoveBar compact={placement==="inline"}/>;
}

// The system tab bar: Liquid Glass on iOS 26 (it floats, shrinks while you scroll and
// shows what's behind it), Material 3 on Android. SF Symbols / Material icons.
export default function TabLayout() {
  const p=usePalette();
  const {unreadMessages}=useWorkspace();
  const tint=Platform.OS==="ios"?DynamicColorIOS({light:"#007AFF",dark:"#0A84FF"}):p.accent;
  return <View style={{flex:1,backgroundColor:p.bg}}>
    <NativeTabs minimizeBehavior="onScrollDown" tintColor={tint} labelStyle={{fontSize:10,fontWeight:"600"}}
      backgroundColor={Platform.OS==="android"?p.card:undefined} indicatorColor={Platform.OS==="android"?p.greenSoft:undefined}>
      {Platform.OS==="ios"?<NativeTabs.BottomAccessory><Accessory/></NativeTabs.BottomAccessory>:null}
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Today</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{default:"sun.max",selected:"sun.max.fill"}} md="wb_sunny"/>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="dialer">
        <NativeTabs.Trigger.Label>Calls</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{default:"phone",selected:"phone.fill"}} md="call"/>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="inbox">
        <NativeTabs.Trigger.Label>Messages</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{default:"message",selected:"message.fill"}} md="chat_bubble"/>
        {unreadMessages?<NativeTabs.Trigger.Badge>{String(unreadMessages)}</NativeTabs.Trigger.Badge>:null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="contacts">
        <NativeTabs.Trigger.Label>Contacts</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{default:"person.crop.circle",selected:"person.crop.circle.fill"}} md="account_circle"/>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="more">
        <NativeTabs.Trigger.Label>More</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{default:"ellipsis.circle",selected:"ellipsis.circle.fill"}} md="more_horiz"/>
      </NativeTabs.Trigger>
    </NativeTabs>
    <FloatingCoveBar/>
  </View>;
}
