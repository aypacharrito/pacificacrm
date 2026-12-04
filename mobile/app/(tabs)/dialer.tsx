import {ScaledText as Text} from "../../src/components/Primitives";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import {useNativeVoice} from '../../src/state/NativeVoiceProvider';
import React, { useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, TextInput, View } from "react-native";
import { Screen } from "../../src/components/Screen";
import { Button, Card, Icon, IconTile, ListRow, Muted, PressableScale, Title, usePalette, useDisplayScale } from "../../src/components/Primitives";
import { tileColors } from "../../src/lib/theme";
import type { LiveCallSession } from "../../src/lib/types";
import { openDeviceAction, phoneCallUrl, textMessageUrl } from "../../src/lib/device-actions";
import { useWorkspace } from "../../src/state/WorkspaceProvider";

const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
const letters=["","ABC","DEF","GHI","JKL","MNO","PQRS","TUV","WXYZ","","+",""];

export default function DialerScreen() {
  const voice=useNativeVoice();
  const p = usePalette();
  const scale=useDisplayScale();
  const { workspace } = useWorkspace();
  const liveCall = (workspace.profile.liveCallSession || null) as LiveCallSession | null;
  const [number, setNumber] = useState("");
  const normalized = number.replace(/[^+\d]/g, "");
  const match = useMemo(() => {
    const digits = normalized.replace(/\D/g, "").slice(-10);
    return workspace.leads.find(lead => lead.phone.replace(/\D/g, "").slice(-10) === digits);
  }, [normalized, workspace.leads]);

  async function open(url: string) {
    if (!normalized) return;
    try {
      await openDeviceAction(url, Linking.openURL);
    } catch {
      Alert.alert("Unavailable", "This device could not open the phone service.");
    }
  }

  const keySize=Math.min(84,Math.max(70,78*scale));
  const call=()=>voice.available?void voice.call(normalized).catch(error=>Alert.alert("Call unavailable",String(error.message||error))):void open(phoneCallUrl(normalized));
  const text=()=>{if(match)router.push(`/conversation/${match.id}`);else if(voice.available)Alert.alert("Save this contact first", "Add this number in Contacts to text from your Pacifica business line.");else void open(textMessageUrl(normalized));};
  return (
    <Screen>
      <Title>Calls</Title>
      {voice.available&&<Card padded={false}><ListRow title="Pacifica business line" detail={voice.notice}
        icon={<IconTile ios="antenna.radiowaves.left.and.right" android="cell_tower" color={voice.status==="ready"?tileColors.green:tileColors.gray}/>}
        accessory={<Button kind="secondary" title={voice.status==="ready"?"Pause":voice.status==="starting"?"…":"Turn on"} disabled={voice.status==="starting"||voice.busy} onPress={()=>void (voice.status==="ready"?voice.disable():voice.enable()).catch(error=>Alert.alert("Native calls",String(error.message||error)))}/>} last/></Card>}
      {liveCall ? <Card padded={false}><ListRow title={liveCall.name} detail={`${liveCall.status === "connected" ? "Live on Pacifica web" : "Calling on Pacifica web"} · ${liveCall.phone}`}
        icon={<IconTile ios="waveform" android="graphic_eq" color={tileColors.green}/>} onPress={() => { setNumber(liveCall.phone); if (liveCall.leadId) router.push(`/lead/${liveCall.leadId}`); }} last/></Card> : null}

      <View style={styles.display}>
        <TextInput value={number} onChangeText={setNumber} keyboardType="phone-pad" placeholder=" " showSoftInputOnFocus={false}
          accessibilityLabel="Phone number" selectionColor={p.accent} style={[styles.number,{color:p.text,fontSize:number.length>12?30:38}]}/>
        <View style={{minHeight:30,justifyContent:"center"}}>{match ? <Pressable onPress={()=>router.push(`/lead/${match.id}`)} style={[styles.match,{backgroundColor:p.fill}]}><Text style={{ color: p.text, fontSize: 14, fontWeight: "500" }}>{match.name}</Text></Pressable> : number ? <Text onPress={()=>router.push("/contacts")} style={{color:p.accent,fontSize:15}}>Add number</Text> : null}</View>
      </View>

      <View style={styles.pad}>
        {keys.map((key,index) => (
          <PressableScale key={key} scaleTo={.9} accessibilityRole="button" accessibilityLabel={key}
            onPress={() => setNumber(value => value + key)} style={[styles.key, { width:keySize, height:keySize, borderRadius:keySize/2, backgroundColor: p.fill }]}>
            <Text style={[styles.keyText, { color: p.text }]}>{key}</Text>
            {letters[index]?<Text style={{color:p.text,fontSize:10,fontWeight:"700",letterSpacing:1.6,marginTop:-3}}>{letters[index]}</Text>:null}
          </PressableScale>
        ))}
      </View>
      <View style={styles.actions}>
        <PressableScale scaleTo={.9} accessibilityRole="button" accessibilityLabel="Text this number" disabled={!normalized} onPress={text} style={[styles.side,{width:keySize,height:keySize}]}>
          {normalized?<Icon ios="message.fill" android="chat_bubble" size={24} color={p.accent}/>:null}
        </PressableScale>
        <PressableScale scaleTo={.9} accessibilityRole="button" accessibilityLabel="Call" disabled={!normalized} onPress={call} style={[styles.call,{width:keySize,height:keySize,borderRadius:keySize/2}]}>
          <Icon ios="phone.fill" android="call" size={32} color="#FFFFFF"/>
        </PressableScale>
        <PressableScale scaleTo={.9} accessibilityRole="button" accessibilityLabel="Delete" disabled={!number} onPress={() => setNumber(value => value.slice(0, -1))} style={[styles.side,{width:keySize,height:keySize}]}>
          {number?<Icon ios="delete.left.fill" android="backspace" size={26} color={p.muted}/>:null}
        </PressableScale>
      </View>
      <Muted style={{textAlign:"center",fontSize:13}}>{voice.available?"Business calls use your Pacifica number. Incoming calls need notifications and a connection.":"Calls and texts use your phone’s own number and open in Phone and Messages."}</Muted>
    </Screen>
  );
}

const styles = StyleSheet.create({
  display: { alignItems: "center", gap: 4, paddingTop: 8 },
  number: { minHeight: 52, width: "100%", textAlign: "center", fontWeight: "400", letterSpacing: 1, fontVariant: ["tabular-nums"] },
  match: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  pad: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 24, rowGap: 16, paddingHorizontal: 18 },
  key: { alignItems: "center", justifyContent: "center" },
  keyText: { fontSize: 34, fontWeight: "400", lineHeight: 40 },
  actions: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 24, marginTop: 2 },
  side: { alignItems: "center", justifyContent: "center" },
  call: { backgroundColor: "#34C759", alignItems: "center", justifyContent: "center" },
});
