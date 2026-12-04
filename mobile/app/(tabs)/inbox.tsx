import {ScaledText as Text} from "../../src/components/Primitives";
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import * as Haptics from "expo-haptics";
import { Screen } from "../../src/components/Screen";
import { Avatar, Card, Icon, Muted, SearchField, Title, usePalette } from "../../src/components/Primitives";
import { useWorkspace } from "../../src/state/WorkspaceProvider";
import type { Communication, Lead } from "../../src/lib/types";

type InboxItem = { lead: Lead; communication: Communication; time: number };

function commTime(item: Communication) {
  const raw = item.sentAt || item.createdAt || item.timestamp || item.at || "";
  const value = new Date(raw).getTime();
  return Number.isFinite(value) ? value : 0;
}
// Messages-style time: "6:13 PM" today, "Yesterday", weekday this week, else a date.
function when(time: number) {
  const date = new Date(time), now = new Date();
  const days = Math.floor((new Date(now.toDateString()).getTime() - new Date(date.toDateString()).getTime()) / 86400000);
  if (days <= 0) return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: "long" });
  return date.toLocaleDateString(undefined, { month: "numeric", day: "numeric", year: "2-digit" });
}

export default function InboxScreen() {
  const p = usePalette();
  const [search,setSearch] = useState("");
  const { workspace, markMessagesRead, unreadMessages } = useWorkspace();
  // Opening Messages marks everything read, so keep the count we arrived with for the blue dots.
  const [unreadAtOpen] = useState(unreadMessages);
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
    <SearchField label="Search conversations" value={search} onChangeText={setSearch}/>
    <Card padded={false}>
      {results.map(({lead,communication,time},index)=>{
        const preview=String(communication.body||communication.text||communication.subject||"Message");
        const inbound=String(communication.direction||"").includes("inbound");
        const last=index===results.length-1;
        return <Pressable key={lead.id} accessibilityRole="button" accessibilityLabel={lead.name+", "+preview}
          onPress={()=>{void Haptics.selectionAsync();router.push(communication.channel==="sms"?`/conversation/${lead.id}`:`/lead/${lead.id}`)}}
          style={({pressed})=>[styles.row,{backgroundColor:pressed?p.fill:"transparent"}]}>
          <View style={[styles.unread,{backgroundColor:inbound&&index<unreadAtOpen?p.accent:"transparent"}]}/>
          <Avatar name={lead.name} size={46}/>
          <View style={[styles.copy,{borderBottomColor:p.border,borderBottomWidth:last?0:StyleSheet.hairlineWidth}]}>
            <View style={styles.line}>
              <Text style={[styles.name,{color:p.text}]} numberOfLines={1}>{lead.name}</Text>
              {time>0&&<Text style={[styles.date,{color:p.muted}]}>{when(time)}</Text>}
              <Icon ios="chevron.right" android="chevron_right" size={11} color={p.muted} weight="bold"/>
            </View>
            <Text numberOfLines={2} style={{color:p.muted,fontSize:15,lineHeight:20}}>{communication.channel==="email"?"✉︎ ":""}{preview}</Text>
          </View>
        </Pressable>;
      })}
      {!results.length&&<View style={{padding:18}}><Muted>{items.length?"No results.":"No conversations yet."}</Muted></View>}
    </Card>
  </Screen>;
}
const styles=StyleSheet.create({
  row:{flexDirection:"row",alignItems:"center",gap:10,paddingLeft:6},
  unread:{width:9,height:9,borderRadius:5},
  copy:{flex:1,minWidth:0,paddingVertical:11,paddingRight:16,gap:2},line:{flexDirection:"row",gap:6,alignItems:"center"},
  name:{fontSize:17,fontWeight:"600",flex:1,letterSpacing:-.4},date:{fontSize:15},
});
