import React from "react";
import { Platform, ScrollView, StyleSheet, View, type ScrollViewProps } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {usePalette,useDisplayScale} from "./Primitives";

// A grouped iOS page: system background, 16pt margins, and room at the bottom so
// content scrolls under the floating glass tab bar and the Cove bar.
export function Screen({ children, scroll = true, contentContainerStyle, ...props }: ScrollViewProps & { scroll?: boolean }) {
  const {bg:backgroundColor}=usePalette();
  const scale=useDisplayScale();
  if (!scroll) {
    return <SafeAreaView edges={["top", "left", "right"]} style={[styles.safe, { backgroundColor }]}><View style={styles.fill}>{children}</View></SafeAreaView>;
  }
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.safe, { backgroundColor }]}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        {...props}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={[styles.content, {gap:16*Math.min(scale,1.15)}, contentContainerStyle]}
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  fill: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: Platform.OS === "ios" ? 140 : 120, gap: 16 },
});
