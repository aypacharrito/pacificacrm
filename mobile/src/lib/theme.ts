// iOS system colors (Human Interface Guidelines), used on both platforms so the
// app reads like a native iPhone app: grouped backgrounds, layered fills and
// hairline separators instead of borders.
export const colors = {
  green: "#007AFF",
  greenDark: "#0A84FF",
  greenSoft: "#E5F1FF",
  text: "#000000",
  muted: "rgba(60,60,67,0.6)",
  border: "rgba(60,60,67,0.29)",
  bg: "#F2F2F7",
  card: "#FFFFFF",
  fill: "rgba(118,118,128,0.12)",
  danger: "#FF3B30",
  warning: "#FF9500",
  success: "#34C759",
  darkBg: "#000000",
  darkCard: "#1C1C1E",
  darkElevated: "#2C2C2E",
  darkText: "#FFFFFF",
  darkMuted: "rgba(235,235,245,0.6)",
  darkBorder: "rgba(84,84,88,0.65)",
  darkFill: "rgba(118,118,128,0.24)",
  darkDanger: "#FF453A",
  darkWarning: "#FF9F0A",
  darkSuccess: "#30D158",
};

// Accent choices (Settings → Appearance), as Apple's light/dark system tints.
export const accents: Record<string, {light: string; dark: string}> = {
  blue: {light: "#007AFF", dark: "#0A84FF"},
  teal: {light: "#30B0C7", dark: "#40C8E0"},
  violet: {light: "#AF52DE", dark: "#BF5AF2"},
  rose: {light: "#FF2D55", dark: "#FF375F"},
  amber: {light: "#FF9500", dark: "#FF9F0A"},
  slate: {light: "#8E8E93", dark: "#98989D"},
};

// Square app-style icon tiles (Settings rows, Today tiles).
export const tileColors = {
  blue: "#0A84FF", green: "#30D158", orange: "#FF9F0A", red: "#FF453A", purple: "#BF5AF2",
  indigo: "#5E5CE6", teal: "#40C8E0", gray: "#8E8E93", pink: "#FF375F", yellow: "#FFD60A",
};
