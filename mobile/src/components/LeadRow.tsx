import { router } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";
import type { Lead } from "../lib/types";
import { displayStage, formatPhone, isHotLead, leadSubtitle } from "../lib/lead";
import { Avatar, Icon, ScaledText as Text, usePalette } from "./Primitives";

// A Contacts-style row: avatar, name, one quiet detail line, and a priority dot.
export function LeadRow({ lead, last = false }: { lead: Lead; last?: boolean }) {
  const p = usePalette();
  const detail = [lead.lastCallResult ? `Last call: ${lead.lastCallResult}` : "", leadSubtitle(lead) || displayStage(lead)].filter(Boolean).join(" · ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${lead.name || "Unnamed contact"}, ${formatPhone(lead.phone)}${isHotLead(lead) ? ", priority" : ""}`}
      onPress={() => { void Haptics.selectionAsync(); router.push(`/lead/${lead.id}`); }}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? p.fill : "transparent" }]}
    >
      <Avatar name={lead.name || "?"} size={42} />
      <View style={[styles.body, { borderBottomColor: p.border, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth }]}>
        <View style={styles.copy}>
          <View style={styles.topline}>
            <Text numberOfLines={1} style={[styles.name, { color: p.text }]}>{lead.name || "Unnamed contact"}</Text>
            {isHotLead(lead) ? <View accessibilityElementsHidden style={[styles.dot, { backgroundColor: p.warning }]} /> : null}
          </View>
          <Text numberOfLines={1} style={[styles.meta, { color: p.muted }]}>{[formatPhone(lead.phone), detail].filter(Boolean).join(" · ")}</Text>
        </View>
        <Icon ios="chevron.right" android="chevron_right" size={13} color={p.muted} weight="bold" />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 16 },
  body: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11, paddingRight: 16 },
  copy: { flex: 1, gap: 2 },
  topline: { flexDirection: "row", alignItems: "center", gap: 7 },
  name: { flexShrink: 1, fontWeight: "600", fontSize: 17, letterSpacing: -.4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  meta: { fontSize: 14 },
});
