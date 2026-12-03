import directory from '../../desktop/carrier-portals.json';

export const carrierPortals = directory;
export type CarrierPortal = (typeof carrierPortals)[number];

export function quoterIntent(request: string): string | null {
  const text = request.toLowerCase().trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  const match = /^(?:(?:please |por favor )?(?:open|launch|show|abre|abrir|muestra) (?:the |my |el |la )?)(.+)$/.exec(text);
  if (!match) return null;
  const target = match[1].replace(/ (?:in (?:a |an |the )?(?:pacifica )?tab|in pacifica)$/, '')
    .replace(/^(?:carrier portal for |portal de |agent portal for )/, '').replace(/(?:'s)? (?:agent |carrier )?(?:portal|website|site|tab)$/, '');
  if (['quoter', 'rater', 'rate test', 'rate books', 'carrier portals', 'carriers', 'cotizador'].includes(target)) return 'quoter';
  return carrierPortals.find(carrier => carrier.aliases.includes(target))?.id ?? null;
}
