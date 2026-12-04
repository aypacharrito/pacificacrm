import {ScaledText as Text} from "../../src/components/Primitives";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import React, { useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Screen } from "../../src/components/Screen";
import { Avatar, Button, Card, FadeIn, Field, Icon, Muted, PressableScale, Title, usePalette } from "../../src/components/Primitives";
import { displayStage, formatPhone } from "../../src/lib/lead";
import { openDeviceAction, phoneCallUrl } from "../../src/lib/device-actions";
import { useWorkspace } from "../../src/state/WorkspaceProvider";

const outcomes = ["Contacted", "Quoted", "Appointment Set", "Sold", "Follow-up", "No answer"];

export default function LeadDetailScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = Number(params.id);
  const p = usePalette();
  const { workspace, updateLead, syncing } = useWorkspace();
  const lead = useMemo(() => workspace.leads.find(item => item.id === id), [workspace.leads, id]);
  const [note, setNote] = useState("");

  if (!lead) {
    return <Screen><Title>Lead not found</Title><Button title="Back" kind="secondary" onPress={() => router.back()} /></Screen>;
  }

  async function openUrl(url: string) {
    try {
      await openDeviceAction(url, Linking.openURL);
    } catch (error) {
      Alert.alert("Unable to open", error instanceof Error ? error.message : "Try again.");
    }
  }

  async function saveNote() {
    const cleaned = note.trim();
    if (!cleaned || !lead) return;
    const timestamp = new Date().toLocaleString();
    const combined = [lead.notes?.trim(), `[Mobile ${timestamp}] ${cleaned}`].filter(Boolean).join("\n");
    await updateLead(lead.id, { notes: combined, lastContact: new Date().toISOString() });
    setNote("");
  }

  const fields: Array<[string, string]> = [
    ["Stage", displayStage(lead)],
    ["Outcome", lead.outcome || "Not contacted"],
    ["Product", lead.product],
    ["Source", lead.source],
    ["Address", [lead.address, lead.city, lead.state, lead.zip].filter(Boolean).join(", ")],
    ["Birthday", lead.dateOfBirth || ""],
    ["License", [lead.licenseNumber, lead.licenseState].filter(Boolean).join(" · ")],
    ["VIN", lead.vin || ""],
    ["Follow-up", lead.followUp ? new Date(lead.followUp).toLocaleString() : ""],
  ];
  const shown = fields.filter(([, value]) => Boolean(value && value !== "—"));

  return (
    <Screen>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} onPress={() => router.back()} style={[styles.back, { backgroundColor: p.fill }]}>
        <Icon ios="chevron.left" android="arrow_back" size={17} color={p.text} weight="bold" />
      </Pressable>

      {/* Contact card header, like the iPhone's Contacts app. */}
      <FadeIn style={styles.hero}>
        <Avatar name={lead.name} size={96} />
        <Text style={[styles.heroName, { color: p.text }]}>{lead.name}</Text>
        <Muted>{lead.line === "home-auto" ? "Home & Auto" : "Life"}{lead.product ? ` · ${lead.product}` : ""}</Muted>
      </FadeIn>

      <View style={styles.actions}>
        <Action label="message" ios="message.fill" android="chat_bubble" onPress={() => router.push(`/conversation/${lead.id}`)} disabled={!lead.phone || lead.smsOptOut || lead.doNotCall} />
        <Action label="call" ios="phone.fill" android="call" onPress={() => void openUrl(phoneCallUrl(lead.phone))} disabled={!lead.phone || lead.doNotCall} />
        <Action label="mail" ios="envelope.fill" android="mail" onPress={() => void openUrl(`mailto:${lead.email}`)} disabled={!lead.email || lead.emailOptOut} />
      </View>

      {lead.doNotCall ? <Card><Text style={{ color: p.danger, fontWeight: "600" }}>Do Not Call is on for this contact.</Text></Card> : null}

      <Card padded={false}>
        <Detail label="phone" value={formatPhone(lead.phone)} accent={!lead.doNotCall && Boolean(lead.phone)} onPress={lead.phone && !lead.doNotCall ? () => void openUrl(phoneCallUrl(lead.phone)) : undefined} last={!lead.email} />
        {lead.email ? <Detail label="email" value={lead.email} accent={!lead.emailOptOut} onPress={lead.emailOptOut ? undefined : () => void openUrl(`mailto:${lead.email}`)} last /> : null}
      </Card>

      <Card padded={false}>
        {shown.map(([label, value], index) => <Detail key={label} label={label.toLowerCase()} value={value} last={index === shown.length - 1} />)}
      </Card>

      <Text style={[styles.groupLabel, { color: p.muted }]}>QUICK OUTCOME</Text>
      <View style={styles.outcomes}>
        {outcomes.map(outcome => {
          const selected = lead.outcome === outcome;
          return <PressableScale key={outcome} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => void updateLead(lead.id, {
            outcome,
            sourceDisposition: outcome,
            lastContact: new Date().toISOString(),
            attempts: Number(lead.attempts || 0) + 1,
            lastAttemptAt: new Date().toISOString(),
          })} style={[styles.chip, { backgroundColor: selected ? p.accent : p.card }]}>
            {selected ? <Icon ios="checkmark" android="check" size={13} color="#FFFFFF" weight="bold" /> : null}
            <Text style={{ color: selected ? "#FFFFFF" : p.text, fontSize: 15, fontWeight: "500" }}>{outcome}</Text>
          </PressableScale>;
        })}
      </View>

      <Card style={{ gap: 12 }}>
        <Text style={[styles.sectionTitle, { color: p.text }]}>Add a note</Text>
        <Field value={note} onChangeText={setNote} placeholder="Type a note…" multiline style={{ minHeight: 92, paddingTop: 12, textAlignVertical: "top" }} />
        <Button title="Save note" loading={syncing} onPress={() => void saveNote()} disabled={!note.trim()} />
      </Card>

      {lead.notes ? <Card style={{ gap: 8 }}><Text style={[styles.sectionTitle, { color: p.text }]}>Notes</Text><Text selectable style={{ color: p.text, fontSize: 15, lineHeight: 21 }}>{lead.notes}</Text></Card> : null}
    </Screen>
  );
}

function Action({ label, ios, android, onPress, disabled }: { label: string; ios: string; android: string; onPress: () => void; disabled?: boolean }) {
  const p = usePalette();
  return <PressableScale accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={[styles.action, { backgroundColor: p.card }]}>
    <Icon ios={ios as never} android={android} size={22} color={p.accent} />
    <Text style={{ color: p.accent, fontSize: 12, fontWeight: "500" }}>{label}</Text>
  </PressableScale>;
}

function Detail({ label, value, last = false, accent = false, onPress }: { label: string; value: string; last?: boolean; accent?: boolean; onPress?: () => void }) {
  const p = usePalette();
  const body = <View style={[styles.detailRow, { borderBottomColor: p.border, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth }]}>
    <Text style={[styles.detailLabel, { color: p.text }]}>{label}</Text>
    <Text selectable={!onPress} style={[styles.detailValue, { color: accent ? p.accent : p.text }]}>{value}</Text>
  </View>;
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ backgroundColor: pressed ? p.fill : "transparent" })}>{body}</Pressable> : body;
}

const styles = StyleSheet.create({
  back: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", marginTop: 4 },
  hero: { alignItems: "center", gap: 6, marginTop: -8 },
  heroName: { fontSize: 28, fontWeight: "700", letterSpacing: .3, textAlign: "center", marginTop: 6 },
  actions: { flexDirection: "row", gap: 10 },
  action: { flex: 1, minHeight: 64, borderRadius: 18, borderCurve: "continuous", alignItems: "center", justifyContent: "center", gap: 4 },
  detailRow: { paddingVertical: 11, marginLeft: 16, paddingRight: 16, gap: 2 },
  detailLabel: { fontSize: 14 },
  detailValue: { fontSize: 17, letterSpacing: -.3 },
  groupLabel: { fontSize: 13, marginLeft: 16, marginBottom: -8 },
  sectionTitle: { fontSize: 17, fontWeight: "600" },
  outcomes: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
});
