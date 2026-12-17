/**
 * Request-level defenses shared by the proxy (middleware) and the Worker entry:
 * - cross-site writes: a signed-in API call that changes something must come from a Pacifica page,
 * - AI spending: each account gets a fair per-minute and per-day number of AI requests,
 * - security headers on every response.
 */

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * True when a browser sent a state-changing request from another site. Native apps (the Windows app's own fetches,
 * the phone app) send no Origin header and are unaffected; the Windows app's pages are Pacifica pages.
 */
export function crossSiteWrite(method: string, requestUrl: string, origin: string | null, fetchSite: string | null = null) {
  if (!WRITE_METHODS.has(method.toUpperCase())) return false;
  if (fetchSite === "cross-site") return true;
  if (!origin) return false;
  if (origin === "null") return true;
  try { return new URL(origin).origin !== new URL(requestUrl).origin; } catch { return true; }
}

/** AI routes that call the paid model. Each request spends the platform's OpenAI budget. */
export const isAiSpendPath = (path: string) => /^\/api\/(ai|automation\/warming|miner\/(prospects|public-records))(\/|$)/.test(path);

export type AiLimits = {perMinute: number; perDay: number};
export function aiLimits(env: Record<string, string | undefined> = process.env): AiLimits {
  const number = (value: string | undefined, fallback: number) => {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
  };
  return {perMinute: number(env.PACIFICA_AI_PER_MINUTE, 40), perDay: number(env.PACIFICA_AI_PER_DAY, 2000)};
}

export function aiLimitKeys(accountId: string, now = Date.now()) {
  const id = accountId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 160) || "unknown";
  return {
    minute: `pacifica:ratelimit:ai:m:${id}:${Math.floor(now / 60_000)}`,
    day: `pacifica:ratelimit:ai:d:${id}:${new Date(now).toISOString().slice(0, 10)}`,
  };
}

type Redis = (command: Array<string | number>) => Promise<unknown>;
/**
 * Counts one AI request for the account. Returns the seconds to wait when a limit is reached, or 0. Storage problems
 * never block work (fail open): this guards the budget, it is not the access check.
 */
export async function aiRateLimit(redis: Redis, accountId: string, limits = aiLimits(), now = Date.now()) {
  const keys = aiLimitKeys(accountId, now);
  try {
    const [minute, day] = await Promise.all([redis(["INCR", keys.minute]), redis(["INCR", keys.day])]);
    if (Number(minute) === 1) await redis(["EXPIRE", keys.minute, 120]);
    if (Number(day) === 1) await redis(["EXPIRE", keys.day, 60 * 60 * 26]);
    if (Number(day) > limits.perDay) return Math.ceil((Date.parse(new Date(now).toISOString().slice(0, 10) + "T00:00:00Z") + 86_400_000 - now) / 1000);
    if (Number(minute) > limits.perMinute) return 60 - Math.floor((now % 60_000) / 1000);
  } catch { /* fail open */ }
  return 0;
}

/**
 * Headers every Pacifica response carries. A response that already set one (for example the sandbox CSP on message
 * media or carrier logos) keeps its own value.
 */
export const securityHeaders: Record<string, string> = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), interest-cohort=()",
  // Not a full script policy (the app and its sign-in provider use inline bootstraps): it stops framing (clickjacking),
  // plugins and <base> hijacking without touching how pages load.
  "Content-Security-Policy": "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; upgrade-insecure-requests",
  // A page Pacifica opens (a carrier site, a link in an email) can't reach back through window.opener and swap this tab
  // for a look-alike sign-in page (reverse tabnabbing); popups Pacifica itself opens keep working.
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "X-Permitted-Cross-Domain-Policies": "none",
};

/**
 * API answers other sites must never load as a resource (an <img>/<script> tag on an attacker's page that would pull a
 * signed-in user's JSON into a cross-origin process). Links meant to be opened from outside Pacifica keep working:
 * message attachments (opened from texts and email) and the calendar feed (fetched by calendar apps' servers).
 */
export function resourcePolicyFor(path: string) {
  if (!path.startsWith("/api/")) return null;
  if (path.startsWith("/api/message-media/") || path === "/api/calendar/feed" || path === "/api/carriers/logo") return null;
  return "same-origin";
}

export function withSecurityHeaders(response: Response, secure = true, path = ""): Response {
  let headers: Headers;
  try { headers = response.headers; headers.set("X-Pacifica-Check", "1"); headers.delete("X-Pacifica-Check"); }
  catch { // immutable headers (a fetched asset): copy the response
    response = new Response(response.body, response);
    headers = response.headers;
  }
  for (const [name, value] of Object.entries(securityHeaders)) {
    if (name === "Strict-Transport-Security" && !secure) continue;
    if (!headers.has(name)) headers.set(name, value);
  }
  const resource = resourcePolicyFor(path);
  if (resource && !headers.has("Cross-Origin-Resource-Policy")) headers.set("Cross-Origin-Resource-Policy", resource);
  return response;
}

/**
 * Public forms and checkout anyone can post to without signing in. Each visitor address gets a small hourly budget, so
 * a script can't flood a workspace with fake leads (and the texts they trigger), test stolen cards against checkout or
 * mass-create Stripe sessions.
 */
export const PUBLIC_WRITE_LIMITS: Record<string, number> = {
  "/api/lead-capture": 20,
  "/api/quote-intake": 20,
  "/api/inbound": 60,
  "/api/stripe/checkout": 10,
  "/api/desktop/sign-in": 30,
};

export async function publicWriteLimit(redis: Redis, path: string, method: string, address: string, now = Date.now()) {
  const limit = PUBLIC_WRITE_LIMITS[path];
  if (!limit || method.toUpperCase() !== "POST") return 0;
  const who = address.replace(/[^0-9a-fA-F:.]/g, "").slice(0, 64) || "unknown";
  const hour = Math.floor(now / 3_600_000);
  const key = `pacifica:ratelimit:public:${path.slice(5).replace(/\//g, "-")}:${who}:${hour}`;
  try {
    const count = Number(await redis(["INCR", key]));
    if (count === 1) await redis(["EXPIRE", key, 3_700]);
    if (count > limit) return Math.ceil(((hour + 1) * 3_600_000 - now) / 1000);
  } catch { /* fail open */ }
  return 0;
}

/** Constant-time check of an `Authorization: Bearer <secret>` header (scheduler and integration secrets). */
export function bearerMatches(header: string | null, secret: string | undefined) {
  const wanted = (secret || "").trim();
  if (!wanted) return false;
  const given = header || "", expected = `Bearer ${wanted}`;
  let difference = given.length ^ expected.length;
  for (let index = 0; index < expected.length; index += 1) difference |= (given.charCodeAt(index) || 0) ^ expected.charCodeAt(index);
  return difference === 0;
}
