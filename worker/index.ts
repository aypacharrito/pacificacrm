/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { withSecurityHeaders } from "../app/lib/request-guard";

interface Env {
  ASSETS: Fetcher;
  CRON_SECRET?: string;
  PACIFICA_SCHEDULE_FOLLOW_UPS?: string;
  ONYX_URL?: string;
  DB?: D1Database;
  IMAGES?: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ScheduledController {
  scheduledTime: number;
  cron: string;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);

  if (url.pathname === "/_vinext/image") {
    if (!env.IMAGES) {
      // No Cloudflare Images binding on this host: serve the original file, and only from this site.
      const src = url.searchParams.get("url") || "";
      if (!src.startsWith("/") || src.startsWith("//") || src.startsWith("/\\")) return new Response("Bad image address", { status: 400 });
      return env.ASSETS.fetch(new Request(new URL(src, request.url)));
    }
    const images = env.IMAGES;
    const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
    return handleImageOptimization(request, {
      fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
      transformImage: async (body, { width, format, quality }) => {
        const result = await images.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
        return result.response();
      },
    }, allowedWidths);
  }

  return handler.fetch(request, env, ctx);
}

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const response = await route(request, env, ctx);
    // Every page and API answer gets HSTS, nosniff, anti-framing and a referrer policy (see request-guard).
    return response.status === 101 || response.webSocket ? response : withSecurityHeaders(response, new URL(request.url).protocol === "https:", new URL(request.url).pathname);
  },

  // Cloudflare's 5-minute trigger keeps connected mail and calendars in sync while every window is closed. Cove's net
  // is event-driven (Gmail push, incoming texts, finished calls and new leads ping it); the scheduler only runs its
  // hourly safety pass, which catches a lost ping and the daily items (renewals, the morning brief). Mailboxes without
  // push (Outlook, iCloud) ping Cove when the sync stores new mail. The follow-up
  // engine can text and email customers on saved rules, so it only joins when PACIFICA_SCHEDULE_FOLLOW_UPS is "true".
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const secret = env.CRON_SECRET?.trim();
    if (!secret) {
      console.warn("[scheduler] CRON_SECRET is not set; scheduled jobs skipped");
      return;
    }
    const origin = (env.ONYX_URL || "https://pacificacrm.com").replace(/\/$/, "");
    const run = async (path: string) => {
      const started = Date.now();
      try {
        const response = await handler.fetch(new Request(origin + path, {headers: {authorization: `Bearer ${secret}`, "x-pacifica-scheduler": controller.cron}}), env, ctx);
        console.info("[scheduler]", {path, status: response.status, ms: Date.now() - started});
      } catch (error) {
        console.error("[scheduler]", {path, error: error instanceof Error ? error.message : "failed"});
      }
    };
    ctx.waitUntil((async () => {
      const first = env.PACIFICA_SCHEDULE_FOLLOW_UPS === "true" ? [...scheduledJobs.first, "/api/cron/follow-ups"] : scheduledJobs.first;
      await Promise.all(first.map(run));
      await run("/api/cron/cove-net?changed=1");
      if (new Date(controller.scheduledTime).getUTCMinutes() < 5) await Promise.all(scheduledJobs.hourly.map(run));
    })());
  },
};

export const scheduledJobs = {
  first: ["/api/cron/connected-accounts"],
  hourly: ["/api/cron/cove-net", "/api/cron/property-feed"],
};

export default worker;
