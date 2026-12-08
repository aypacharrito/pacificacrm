/**
 * True on every real host (Cloudflare Workers through Onyx, or any host that sets PACIFICA_HOSTING). A hosted CRM requires its real sign-in and
 * storage and never falls back to the local owner. Fail-closed: a Worker counts as hosted even when no host setting
 * was given; only a developer's own machine is not hosted (`next dev`, tests, or `PACIFICA_LOCAL_DEV=1` for a local
 * Worker preview).
 */
export function isHostedRuntime(): boolean {
  if (process.env.PACIFICA_HOSTING || process.env.ONYX_ENV) return true;
  if (process.env.PACIFICA_LOCAL_DEV === "1") return false;
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

/** Facts about the running deploy, from whichever host ran it (Onyx's names). */
export function deployInfo() {
  return {
    release: (process.env.ONYX_COMMIT_SHA || "").slice(0, 8) || "local",
    branch: process.env.ONYX_BRANCH || "local",
    environment: process.env.ONYX_ENV || "local",
    url: process.env.ONYX_URL || "local",
  };
}
