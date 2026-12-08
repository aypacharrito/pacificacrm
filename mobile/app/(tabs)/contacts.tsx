import React, { useMemo, useState } from "react";
import { SectionList, StyleSheet, View } from "react-native";
import { Screen } from "../../src/components/Screen";
import { Muted, ScaledText as Text, SearchField, Title, usePalette } from "../../src/components/Primitives";
import { LeadRow } from "../../src/components/LeadRow";
import { useWorkspace } from "../../src/state/WorkspaceProvider";
import type { Lead } from "../../src/lib/types";

// Contacts, like the iPhone app: a search capsule and A–Z sections in one inset card per letter.
export default function ContactsScreen() {
  const p = usePalette();
  const { workspace, loading, syncing, offline, error, refresh } = useWorkspace();
  const [query, setQuery] = useState("");
  const leads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workspace.leads
      .filter(lead => !lead.deletedAt && (!q || `${lead.name} ${lead.phone} ${lead.email} ${lead.address} ${lead.city}`.toLowerCase().includes(q)))
      .sort((a,b) => (a.name || "").localeCompare(b.name || "") || a.id - b.id);
  }, [workspace.leads, query]);
  const sections = useMemo(() => {
    const groups = new Map<string, Lead[]>();
    for (const lead of leads) {
      const first = (lead.name || "").trim().charAt(0).toUpperCase();
      const key = /[A-ZÑ]/.test(first) ? first : "#";
      groups.set(key, [...(groups.get(key) || []), lead]);
    }
    return [...groups.entries()].map(([title, data]) => ({ title, data }));
  }, [leads]);
  return (
    <Screen scroll={false}>
      <SectionList
        sections={sections}
        keyExtractor={lead => String(lead.id)}
        stickySectionHeadersEnabled={false}
        extraData={p.dark}
        contentInsetAdjustmentBehavior="automatic"
        renderSectionHeader={({ section }) => <Text style={[styles.letter, { color: p.muted }]}>{section.title}</Text>}
        renderItem={({ item, index, section }) => <View style={[{ backgroundColor: p.card }, index === 0 && styles.first, index === section.data.length - 1 && styles.last]}>
          <LeadRow lead={item} last={index === section.data.length - 1} />
        </View>}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshing={syncing}
        onRefresh={() => void refresh()}
        initialNumToRender={20}
        ListHeaderComponent={<View style={styles.header}>
          <Title>Contacts</Title>
          <SearchField label="Search contacts" value={query} onChangeText={setQuery} />
          <Muted>{loading ? "Loading contacts…" : `${leads.length} ${leads.length === 1 ? "contact" : "contacts"}`}{offline ? " · Offline" : ""}</Muted>
          {error ? <Muted>{error}</Muted> : null}
        </View>}
        ListEmptyComponent={<View style={styles.empty}><Muted>{loading ? "Loading your workspace…" : query ? "No results." : "No contacts yet."}</Muted></View>}
      />
    </Screen>
  );
}
const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingBottom: 150 },
  header: { gap: 12, marginBottom: 4, paddingTop: 8 },
  letter: { fontSize: 13, fontWeight: "600", marginTop: 18, marginBottom: 6, marginLeft: 16 },
  first: { borderTopLeftRadius: 22, borderTopRightRadius: 22, borderCurve: "continuous", overflow: "hidden" },
  last: { borderBottomLeftRadius: 22, borderBottomRightRadius: 22, borderCurve: "continuous", overflow: "hidden" },
  empty: { padding: 20 },
});
