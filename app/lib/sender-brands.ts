/** Companies that write to the office often, so a follow-up can show the sender's own logo. Logos are fetched only from
 *  the domains listed here (see /api/carriers/logo); every other sender gets their initials. */
export type SenderBrand = {id: string; name: string; domains: string[]; names: string[]};

const brand = (id: string, name: string, domains: string[], ...names: string[]): SenderBrand => ({id, name, domains, names: names.length ? names : [name]});

export const senderBrands: SenderBrand[] = [
  brand('mercury', 'Mercury', ['mercuryinsurance.com', 'mercuryfirst.com'], 'Mercury Insurance', 'Mercury underwriting'),
  brand('bristol-west', 'Bristol West', ['bristolwest.com', 'bwproducers.com']),
  brand('hagerty', 'Hagerty', ['hagerty.com', 'hagertyagent.com']),
  brand('ethos', 'Ethos', ['ethos.com', 'ethoslife.com'], 'Ethos Life'),
  brand('hartford', 'The Hartford', ['thehartford.com'], 'Hartford'),
  brand('employers', 'EMPLOYERS', ['employers.com'], 'EMPLOYERS'),
  brand('foremost', 'Foremost', ['foremost.com']),
  brand('ergo-next', 'ERGO NEXT', ['nextinsurance.com', 'ergonext.com'], 'ERGO NEXT', 'NEXT Insurance'),
  brand('root', 'Root', ['joinroot.com'], 'Root Insurance', 'Root appointment'),
  brand('first-connect', 'First Connect', ['firstconnectinsurance.com']),
  brand('progressive', 'Progressive', ['progressive.com']),
  brand('travelers', 'Travelers', ['travelers.com']),
  brand('liberty-mutual', 'Liberty Mutual', ['libertymutual.com']),
  brand('safeco', 'Safeco', ['safeco.com']),
  brand('nationwide', 'Nationwide', ['nationwide.com']),
  brand('chubb', 'Chubb', ['chubb.com']),
  brand('kemper', 'Kemper', ['kemper.com']),
  brand('geico', 'GEICO', ['geico.com']),
  brand('allstate', 'Allstate', ['allstate.com']),
  brand('caloptima', 'CalOptima', ['caloptima.org']),
  brand('google', 'Google', ['google.com'], 'Google Search Console', 'Google Workspace', 'Google Cloud'),
  brand('microsoft', 'Microsoft', ['microsoft.com']),
  brand('cloudflare', 'Cloudflare', ['cloudflare.com']),
  brand('upstash', 'Upstash', ['upstash.com']),
  brand('telnyx', 'Telnyx', ['telnyx.com']),
  brand('stripe', 'Stripe', ['stripe.com']),
  brand('vercel', 'Vercel', ['vercel.com']),
  brand('github', 'GitHub', ['github.com']),
  brand('openai', 'OpenAI', ['openai.com']),
  brand('anthropic', 'Anthropic', ['anthropic.com']),
];

const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const named = senderBrands.map(item => ({item, pattern: new RegExp(`(?<![\\p{L}\\p{N}])(?:${item.names.map(escaped).join('|')})(?![\\p{L}\\p{N}])`, 'u')}));

/** The company behind a follow-up: by the sender's address first, then by a company named in the text (exact capitals,
 *  so "employers" or "root" in a sentence never becomes a logo). */
export function senderBrand(email: string, ...texts: string[]): SenderBrand | null {
  const host = email.trim().toLowerCase().match(/@([a-z0-9.-]+)>?$/)?.[1] || '';
  if (host) {
    const found = senderBrands.find(item => item.domains.some(domain => host === domain || host.endsWith('.' + domain)));
    if (found) return found;
  }
  for (const text of texts) {
    const found = text ? named.find(entry => entry.pattern.test(text)) : undefined;
    if (found) return found.item;
  }
  return null;
}

/** "Lawrence Smith" → "LS", "adi@spot.com" → "A". */
export function initialsOf(name: string) {
  const words = name.replace(/@.*$/, '').replace(/[^\p{L}\p{N}\s.-]/gu, ' ').split(/[\s.-]+/).filter(Boolean);
  if (!words.length) return '';
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
}

/** One of six steady colours per person, so the same sender always looks the same. */
export function toneOf(name: string) {
  let sum = 0;
  for (const char of name.toLowerCase()) sum = (sum * 31 + char.codePointAt(0)!) >>> 0;
  return sum % 6;
}
