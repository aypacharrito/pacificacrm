import {ScaledText as Text} from "../../src/components/Primitives";
import { router } from "expo-router";
import NoteReminders from "../../src/components/NoteReminders";
import React, { useMemo } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";
import { Screen } from "../../src/components/Screen";
import { Card, FadeIn, Icon, IconTile, ListRow, Muted, Pill, PressableScale, SectionHeader, Title, useDisplayScale, usePalette } from "../../src/components/Primitives";
import CoveMark from "../../src/components/CoveMark";
import { LeadRow } from "../../src/components/LeadRow";
import { followUpDue, isHotLead } from "../../src/lib/lead";
import { tileColors } from "../../src/lib/theme";
import { useWorkspace } from "../../src/state/WorkspaceProvider";

export default function TodayScreen() {
  const p = usePalette();
  const { workspace, loading, offline, error, refresh } = useWorkspace();

  const hot = useMemo(() => workspace.leads.filter(lead => !lead.deletedAt && isHotLead(lead)), [workspace.leads]);
  const due = useMemo(() => workspace.leads.filter(lead => !lead.deletedAt && followUpDue(lead)), [workspace.leads]);
  const active = useMemo(() => workspace.leads.filter(lead => !lead.deletedAt), [workspace.leads]);
  const callsToday = useMemo(() => {
    const today = new Date().toDateString();
    return workspace.callLogs.filter(log => new Date(log.startedAt).toDateString() === today).length;
  }, [workspace.callLogs]);

  const queue = useMemo(() => {
    const unique = new Map<number, (typeof workspace.leads)[number]>();
    [...due, ...hot, ...active].forEach(lead => unique.set(lead.id, lead));
    return [...unique.values()].slice(0, 6);
  }, [due, hot, active]);
  const date = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

  return (
    <Screen refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void refresh()} tintColor={p.muted} />}>
      <Title eyebrow={date} trailing={<Pill active={offline} tone={offline ? p.warning : p.success}>{offline ? "Offline" : "Synced"}</Pill>}>Today</Title>

      {error ? <Card><Text style={{ color: offline ? p.warning : p.danger, fontWeight: "600" }}>{error}</Text></Card> : null}

      {/* Four equal squares: the day at a glance. */}
      <View style={styles.grid}>
        <Metric index={0} label="Follow-ups" value={due.length} ios="clock.fill" android="schedule" color={tileColors.orange} onPress={() => router.push("/contacts")} />
        <Metric index={1} label="Priority" value={hot.length} ios="flame.fill" android="local_fire_department" color={tileColors.red} onPress={() => router.push("/contacts")} />
        <Metric index={2} label="Calls today" value={callsToday} ios="phone.fill" android="call" color={tileColors.green} onPress={() => router.push("/dialer")} />
        <Metric index={3} label="Contacts" value={active.length} ios="person.2.fill" android="group" color={tileColors.blue} onPress={() => router.push("/contacts")} />
      </View>

      <FadeIn index={4}>
        <PressableScale accessibilityRole="button" accessibilityLabel="Ask Cove" onPress={() => router.push("/ai")} style={[styles.cove, { backgroundColor: p.card }]}>
          <CoveMark size={44} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.coveTitle, { color: p.text }]}>Ask Cove</Text>
            <Muted numberOfLines={2}>Who to call first, a follow-up text, or a photo of a business card.</Muted>
          </View>
          <Icon ios="chevron.right" android="chevron_right" size={14} color={p.muted} weight="bold" />
        </PressableScale>
      </FadeIn>

      <NoteReminders />

      <SectionHeader action={queue.length ? "See all" : undefined} onAction={() => router.push("/contacts")}>Next up</SectionHeader>
      <Card padded={false}>
        {queue.length ? queue.map((lead, index) => <LeadRow key={lead.id} lead={lead} last={index === queue.length - 1} />) : <View style={{ padding: 18 }}><Muted>No contacts yet. Add or import them in Pacifica on the web, then pull down to refresh.</Muted></View>}
      </Card>

      <Card padded={false}>
        <ListRow title="Drive Mode" detail="A simple calling queue for safe stops" icon={<IconTile ios="car.fill" android="directions_car" color={tileColors.indigo} />} onPress={() => router.push("/drive")} />
        <ListRow last title="Calendar" detail="Appointments and payment dates" icon={<IconTile ios="calendar" android="calendar_month" color={tileColors.red} />} onPress={() => router.push("/calendar")} />
      </Card>
    </Screen>
  );
}

function Metric({ label, value, ios, android, color, onPress, index }: { label: string; value: number; ios: string; android: string; color: string; onPress: () => void; index: number }) {
  const p = usePalette();
  const scale = useDisplayScale();
  return (
    <FadeIn index={index} style={styles.cell}>
      <PressableScale accessibilityRole="button" accessibilityLabel={`${value} ${label}`} onPress={onPress} style={[styles.metric, { backgroundColor: p.card }]}>
        <IconTile ios={ios as never} android={android} color={color} size={32} />
        <View>
          <Text style={[styles.metricValue, { color: p.text, fontSize: 34, lineHeight: 40 }]}>{value}</Text>
          <Text style={{ color: p.muted, fontSize: 14 * Math.min(scale, 1.1), fontWeight: "500" }}>{label}</Text>
        </View>
      </PressableScale>
    </FadeIn>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
  cell: { width: "48.4%" },
  metric: { aspectRatio: 1.3, borderRadius: 26, borderCurve: "continuous", padding: 16, justifyContent: "space-between" },
  metricValue: { fontWeight: "700", letterSpacing: -.5, fontVariant: ["tabular-nums"] },
  cove: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, borderRadius: 26, borderCurve: "continuous" },
  coveTitle: { fontSize: 17, fontWeight: "600", letterSpacing: -.4 },
});
