import {carrierPortals} from "../../../lib/carrier-portals";
import {senderBrands} from "../../../lib/sender-brands";
import {acceptableImage, fallbackIcons, iconCandidates, rankIcons} from "../../../lib/carrier-logo";

export const runtime = "nodejs";

const WEEK = 60 * 60 * 24 * 7;
const headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36", Accept: "text/html,image/*;q=0.9,*/*;q=0.5"};

async function get(url: string, ms: number) {
  return fetch(url, {headers, redirect: "follow", signal: AbortSignal.timeout(ms)});
}

/** GET /api/carriers/logo?id=mercury → the logo of that carrier or known sender, fetched from its listed domains and cached for a week.
 *  404 means "show the letter tile". Unknown ids never trigger a fetch. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams, id = query.get("id") || "";
  const carrier = carrierPortals.find(item => item.id === id) || senderBrands.find(item => item.id === id);
  if (!carrier) return new Response(null, {status: 404});
  // icon=1 → the full-bleed home-screen icon first, for round pictures; otherwise the crispest logo.
  const homeIcon = query.get("icon") === "1";
  // Brand sites (e.g. mercuryinsurance.com) carry better logos than portal sign-in hosts, so try them first.
  const domains = [...carrier.domains].sort((a, b) => Number(/portal|login|agent|producer|connect/.test(a)) - Number(/portal|login|agent|producer|connect/.test(b)));
  for (const domain of domains) {
    let candidates = fallbackIcons(domain);
    try {
      const page = await get(`https://www.${domain.replace(/^www\./, "")}/`, 5000).catch(() => get(`https://${domain}/`, 5000));
      if (page.ok && (page.headers.get("content-type") || "").includes("html")) candidates = [...rankIcons(iconCandidates(await page.text(), page.url)), ...candidates];
    } catch {}
    if (homeIcon) candidates = [...candidates.filter(icon => icon.rel.includes("apple-touch-icon")), ...candidates.filter(icon => !icon.rel.includes("apple-touch-icon"))];
    for (const icon of candidates.slice(0, 6)) {
      try {
        const image = await get(icon.href, 5000);
        if (!image.ok) continue;
        const body = await image.arrayBuffer();
        const type = (image.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (!acceptableImage(type, body.byteLength)) continue;
        return new Response(body, {headers: {
          "Content-Type": type,
          "Cache-Control": `public, max-age=${WEEK}, s-maxage=${WEEK}, stale-while-revalidate=${WEEK}`,
          // An SVG from another site is only ever shown as an image: no scripts, no outside requests.
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
          "X-Content-Type-Options": "nosniff",
        }});
      } catch {}
    }
  }
  return new Response(null, {status: 404, headers: {"Cache-Control": "public, max-age=3600"}});
}
