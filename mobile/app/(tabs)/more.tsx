import {ScaledText as Text} from "../../src/components/Primitives";
import { useClerk, useUser } from "@clerk/expo";
import { router } from "expo-router";
import React from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Screen } from "../../src/components/Screen";
import { Avatar, Card, Icon, IconTile, ListRow, Muted, Pill, Segmented, Title, usePalette } from "../../src/components/Primitives";
import CoveMark from "../../src/components/CoveMark";
import * as Application from "expo-application";
import { API_URL } from "../../src/lib/api";
import { accents, tileColors } from "../../src/lib/theme";
import { useWorkspace } from "../../src/state/WorkspaceProvider";
import DisplaySizeSlider from "../../src/components/DisplaySizeSlider";

const palettes = ["system", "blue", "teal", "violet", "rose", "amber", "slate"] as const;

// Settings, the iPhone way: a profile card, then grouped rows with colored icon tiles.
export default function MoreScreen() {
  const p = usePalette();
  const { user } = useUser();
  const { signOut } = useClerk();
  const { workspace, syncing, offline, refresh, updateProfile } = useWorkspace();
  const appearance = String(workspace.profile.appearance || "system") as "system" | "light" | "dark";
  const palette = String(workspace.profile.colorPalette || "system");
  const name = user?.fullName || user?.primaryEmailAddress?.emailAddress || "Pacifica user";

  return (
    <Screen>
      <Title>Settings</Title>
      <Card style={styles.profile}>
        <Avatar name={name} size={58} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={1} style={[styles.name, { color: p.text }]}>{name}</Text>
          <Muted numberOfLines={1}>{user?.primaryEmailAddress?.emailAddress || "Pacifica account"}</Muted>
        </View>
        <Pill active={offline} tone={offline ? p.warning : p.success}>{syncing ? "Syncing" : offline ? "Offline" : "Synced"}</Pill>
      </Card>

      <Card padded={false}>
        <ListRow title="Cove" detail="Your assistant for this workspace" icon={<CoveMark size={30} />} onPress={() => router.push("/ai")} />
        <ListRow title="Calendar" icon={<IconTile ios="calendar" android="calendar_month" color={tileColors.red} />} onPress={() => router.push("/calendar")} />
        <ListRow last title="Drive Mode" icon={<IconTile ios="car.fill" android="directions_car" color={tileColors.indigo} />} onPress={() => router.push("/drive")} />
      </Card>

      <Text style={[styles.groupLabel, { color: p.muted }]}>APPEARANCE</Text>
      <Card style={{ gap: 18 }}>
        <Segmented value={appearance} onChange={value => void updateProfile({ appearance: value })}
          options={[{ value: "system", label: "Automatic" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
        <View style={{ gap: 10 }}>
          <Text style={{ color: p.text, fontSize: 17 }}>Accent color</Text>
          <View style={styles.swatches}>
            {palettes.map(value => {
              const selected = palette === value;
              const color = value === "system" ? (p.dark ? "#0A84FF" : "#007AFF") : (p.dark ? accents[value]!.dark : accents[value]!.light);
              return <Pressable key={value} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={value === "system" ? "Follow device" : value === "slate" ? "Graphite" : value}
                hitSlop={6} onPress={() => { void Haptics.selectionAsync(); void updateProfile({ colorPalette: value }); }}
                style={[styles.swatchRing, { borderColor: selected ? color : "transparent" }]}>
                <View style={[styles.swatch, { backgroundColor: color }]}>{value === "system" ? <Icon ios="circle.lefthalf.filled" android="contrast" size={16} color="#FFFFFF" /> : null}</View>
              </Pressable>;
            })}
          </View>
        </View>
        <DisplaySizeSlider />
      </Card>

      <Text style={[styles.groupLabel, { color: p.muted }]}>CONNECTION</Text>
      <Card padded={false}>
        <ListRow title="Sync now" detail={API_URL.replace(/^https?:\/\//, "")} icon={<IconTile ios="arrow.triangle.2.circlepath" android="sync" color={tileColors.blue} />} onPress={() => void refresh()} />
        <ListRow last title="Version" value={`${Application.nativeApplicationVersion || "1.1.0"} (${Application.nativeBuildVersion || "preview"})`} icon={<IconTile ios="info" android="info" color={tileColors.gray} />} />
      </Card>

      <Card padded={false}>
        <ListRow last destructive title="Sign Out" onPress={() => Alert.alert("Sign out of Pacifica?", "Your cached contacts stay on this phone until another account signs in.", [
          { text: "Cancel", style: "cancel" }, { text: "Sign Out", style: "destructive", onPress: () => void signOut() }])} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  profile: { flexDirection: "row", alignItems: "center", gap: 14 },
  name: { fontWeight: "600", fontSize: 20, letterSpacing: -.4 },
  groupLabel: { fontSize: 13, marginLeft: 16, marginBottom: -8, marginTop: 4 },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  swatchRing: { width: 40, height: 40, borderRadius: 20, borderWidth: 2.5, alignItems: "center", justifyContent: "center" },
  swatch: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
});
