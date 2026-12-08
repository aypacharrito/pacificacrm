/** Finds a carrier's own logo on its website, so every carrier in desktop/carrier-portals.json gets a real logo
 *  without anyone uploading one. Only the domains listed for that carrier are ever fetched. */

export type IconCandidate = {href: string; rel: string; sizes: number; type: string};

const ICON_REL = /(?:^|\s)(apple-touch-icon(?:-precomposed)?|icon|shortcut icon|mask-icon|fluid-icon)(?:\s|$)/i;

function attribute(tag: string, name: string) {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
}

/** Every <link> icon on the page, with its largest declared size (svg counts as "any"). */
export function iconCandidates(html: string, base: string): IconCandidate[] {
  const out: IconCandidate[] = [];
  for (const tag of html.slice(0, 400_000).match(/<link\b[^>]*>/gi) || []) {
    const rel = attribute(tag, "rel");
    if (!ICON_REL.test(rel)) continue;
    const raw = attribute(tag, "href");
    if (!raw || raw.startsWith("data:")) continue;
    let href: string;
    try { href = new URL(raw.replace(/&amp;/g, "&"), base).toString(); } catch { continue; }
    if (!href.startsWith("https://")) continue;
    const type = attribute(tag, "type").toLowerCase();
    const sizes = attribute(tag, "sizes").toLowerCase();
    const largest = sizes === "any" ? 1024 : Math.max(0, ...(sizes.match(/\d+(?=x\d+)/g) || []).map(Number));
    out.push({href, rel: rel.toLowerCase(), sizes: largest, type});
  }
  return out;
}

/** Crispest first: an SVG (not a one-colour Safari mask icon), then the biggest bitmap, preferring touch icons. */
export function rankIcons(list: IconCandidate[]): IconCandidate[] {
  const score = (icon: IconCandidate) => {
    const svg = icon.type.includes("svg") || /\.svg(?:$|\?)/i.test(icon.href);
    if (icon.rel.includes("mask-icon")) return -1;
    if (svg) return 10_000;
    const size = icon.sizes || (icon.rel.includes("apple-touch-icon") ? 180 : /\.ico(?:$|\?)/i.test(icon.href) ? 31 : 64);
    return size + (icon.rel.includes("apple-touch-icon") ? 1 : 0);
  };
  return [...list].filter(icon => score(icon) >= 0).sort((a, b) => score(b) - score(a));
}

/** Guesses tried after whatever the page declares. */
export function fallbackIcons(domain: string): IconCandidate[] {
  return [
    {href: `https://${domain}/apple-touch-icon.png`, rel: "apple-touch-icon", sizes: 180, type: "image/png"},
    {href: `https://www.${domain}/apple-touch-icon.png`, rel: "apple-touch-icon", sizes: 180, type: "image/png"},
  ];
}

const IMAGE_TYPES = /^image\/(png|jpeg|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon|avif)$/;
export function acceptableImage(contentType: string, bytes: number) {
  return IMAGE_TYPES.test(contentType.split(";")[0].trim().toLowerCase()) && bytes > 80 && bytes <= 1_500_000;
}
