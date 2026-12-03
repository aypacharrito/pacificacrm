import {ScaledText as Text} from "../../src/components/Primitives";
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Screen } from "../../src/components/Screen";
import { Card, Muted, Title, usePalette } from "../../src/components/Primitives";
import { useWorkspace } from "../../src/state/WorkspaceProvider";
import type { Communication, Lead } from "../../src/lib/types";

type InboxItem = { lead: Lead; communication: Communication; time: number };

function commTime(item: Communication) {
  const raw = item.sentAt || item.createdAt || item.timestamp || item.at || "";
  const value = new Date(raw).getTime();
  return Number.isFinite(value) ? value : 0;
}

export default function InboxScreen() {
  const p = usePalette();
  const [search,setSearch] = useState("");
  const { workspace, markMessagesRead } = useWorkspace();
  useFocusEffect(React.useCallback(() => { void markMessagesRead(); }, [markMessagesRead]));
  const items = useMemo(() => {
    const collected: InboxItem[] = [];
    for (const lead of workspace.leads) {
      for (const communication of Array.isArray(lead.communications) ? lead.communications : []) {
        collected.push({ lead, communication, time: commTime(communication) });
      }
    }
    const latest=new Map<number,InboxItem>();
    for(const item of collected.sort((a,b)=>b.time-a.time)){if(!item.lead.deletedAt&&!latest.has(item.lead.id))latest.set(item.lead.id,item)}
    return Array.from(latest.values());
  }, [workspace.leads]);

  const query=search.trim().toLocaleLowerCase();
  const results=items.filter(({lead,communication})=>!query ||
    [lead.name,communication.body,communication.text,communication.subject].some(value=>String(value||"").toLocaleLowerCase().includes(query)));
  return <Screen>
    <Title>Messages</Title>
    <TextInput accessibilityLabel="Search conversations" placeholder="Search" value={search} onChangeText={setSearch}
      placeholderTextColor={p.muted} selectionColor={p.green} underlineColorAndroid="transparent"
      style={{color:p.text,fontSize:16,minHeight:44,paddingHorizontal:4}}/>
    <Card style={{paddingVertical:0}}>
      {results.map(({lead,communication,time})=>{
        const preview=String(communication.body||communication.text||communication.subject||"Message");
        const initials=lead.name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("");
        return <Pressable key={lead.id} accessibilityRole="button" accessibilityLabel={lead.name+", "+preview}
          onPress={()=>router.push(communication.channel==="sms"?`/conversation/${lead.id}`:`/lead/${lead.id}`)}
          style={({pressed})=>[styles.row,{opacity:pressed ? 0.68 : 1,borderBottomColor:p.border}]}>
          <View style={[styles.avatar,{backgroundColor:p.card}]}><Text style={{color:p.green,fontWeight:"600"}}>{initials}</Text></View>
          <View style={styles.copy}><View style={styles.line}><Text style={[styles.name,{color:p.text}]} numberOfLines={1}>{lead.name}</Text>
            {time>0&&<Text style={[styles.date,{color:p.muted}]}>{new Date(time).toLocaleDateString(undefined,{month:"short",day:"numeric"})}</Text>}</View>
            <Muted numberOfLines={2}>{preview}</Muted></View>
        </Pressable>;
      })}
      {!results.length&&<Muted>{items.length?"No matching conversations.":"No conversations yet."}</Muted>}
    </Card>
  </Screen>;
}
const styles=StyleSheet.create({
  row:{minHeight:66,flexDirection:"row",alignItems:"center",gap:12,paddingVertical:7,borderBottomWidth:StyleSheet.hairlineWidth},
  avatar:{width:40,height:40,borderRadius:20,alignItems:"center",justifyContent:"center"},
  copy:{flex:1,minWidth:0},line:{flexDirection:"row",gap:8,alignItems:"baseline"},
  name:{fontSize:16,fontWeight:"600",flex:1},date:{fontSize:12},
});
