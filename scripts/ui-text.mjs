// Lists the CRM phrases a language still needs: node scripts/ui-text.mjs zh [--all]
import { readFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { COMPONENTS, translateSource } from "../build/ui-text.mjs";

const root = new URL("../", import.meta.url);
/** The owner's private and experimental tools stay in English. */
const PRIVATE = /\/(?:PrivateWorkspace|Archon\w*|Paper\w*|TenPaper\w*|Trading\w*|Arbitrage\w*|Investment\w*|Tax\w*|Property\w*|Opportunit\w*|Assignment\w*|QuoteStudy|DailyResearch|Facebook\w*|TikTok\w*|WholesaleDesk|Finance\w*|Fathom|ExperimentStudio|TrialBatch|RecordingEditor|IntegonSymbol\w*)\.tsx$/;
// Wording that shared code hands to the components.
const LIBRARIES = ["lead-priority", "dialer-layout", "auto-worksheet", "quote-defaults", "rating-choices", "today-notes", "service-notice", "color-palettes", "message-priority", "message-reactions", "quote-readiness", "workspace-layout", "cove-settings", "commercial-qualification", "local-document-parser", "miner-leads", "voice-pilot-browser", "note-reminders", "contacts", "communications", "calendar-navigation", "cove-tasks", "plans", "client-cases", "client-balances", "client-portfolio"];

export function phrases() {
  const found = new Map();
  const walk = folder => readdirSync(new URL(folder, root), { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(`${folder}${entry.name}/`) : [`${folder}${entry.name}`]);
  const components = ["app/CRMClient.tsx", ...walk("app/components/")].filter(file => COMPONENTS.test(`/${file}`) && !PRIVATE.test(file) && !file.endsWith("LanguageProvider.tsx"));
  const libraries = walk("app/lib/").filter(file => LIBRARIES.some(name => file === `app/lib/${name}.ts`));
  for (const file of [...components, ...libraries]) for (const [key, kind] of translateSource(readFileSync(new URL(file, root), "utf8"), file.replace(/\.ts$/, ".tsx")).phrases) if (!found.has(key)) found.set(key, { kind, file });
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const language = process.argv[2] ?? "zh";
  const { default: pack } = await import(`../app/lib/ui-text/${language}.ts`);
  const all = phrases(), missing = [...all].filter(([key]) => process.argv.includes("--all") || !Object.hasOwn(pack, key));
  let file = "";
  for (const [key, from] of missing) { if (from.file !== file) console.log(`# ${file = from.file}`); console.log(key); }
  console.error(`${language}: ${all.size - missing.length} of ${all.size} phrases translated`);
}
