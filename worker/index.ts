/** Cloudflare Worker entry point for the vinext-starter template. */
import {scheduledJobs} from "./schedule";
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
export {PacificaDatabase} from "./database";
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

  // The shared trigger also serves optional time-sensitive follow-ups. Quiet ticks do no I/O.
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const {first, hourly} = scheduledJobs(controller.scheduledTime, env.PACIFICA_SCHEDULE_FOLLOW_UPS === "true");
    if (!first.length && !hourly.length) return;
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
      await Promise.all(first.map(run));
      await Promise.all(hourly.map(run));
    })());
  },
};

export default worker;
