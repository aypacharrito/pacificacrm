// No credentials, broker SDKs or order paths. Both callers use the same snapshot rules.
const feeds = {
  Coinbase: 'https://api.exchange.coinbase.com/products/BTC-USD/book?level=1',
  Bitstamp: 'https://www.bitstamp.net/api/v2/order_book/btcusd/?limit=1',
};
type Venue = keyof typeof feeds;
type Book = {venue:Venue; at:number; ask:number; bid:number; askSize:number; bidSize:number};
type RawBook = {time?:string; timestamp?:string; bids?:unknown[][]; asks?:unknown[][]};

function positive(raw:unknown) {
  if ((typeof raw !== 'string' && typeof raw !== 'number') ||
      !/^\d+(\.\d+)?$/.test(String(raw)) || !(Number(raw)>0 && Number(raw)<1e8)) {
    throw Error('Invalid price or size.');
  }
  return Number(raw);
}

async function read(venue:Venue):Promise<Book> {
  try {
    const r = await fetch(feeds[venue], {
      signal:AbortSignal.timeout(8000), cache:'no-store', credentials:'omit',
      referrerPolicy:'no-referrer', redirect:'error',
    });
    if (!r.ok) throw Error();
    const raw:RawBook = await r.json();
    const at = venue==='Coinbase' ? Date.parse(raw.time || '') : positiveTime(raw.timestamp);
    const bid=positive(raw.bids?.[0]?.[0]), ask=positive(raw.asks?.[0]?.[0]);
    if (!Number.isFinite(at) || bid>=ask) throw Error();
    return {venue,at,ask,bid,askSize:positive(raw.asks?.[0]?.[1]),bidSize:positive(raw.bids?.[0]?.[1])};
  } catch {
    throw Error(venue+' did not return a usable book. Retry or enter quotes manually.');
  }
}

function positiveTime(s:unknown) {
  return typeof s==='string' && /^\d{10}$/.test(s) ? Number(s)*1000 : NaN;
}

function pair(buy:Book, sell:Book, feePct:number, slipPct:number) {
  // Limit both legs and the emergency unwind to visible size. Paper notional only.
  const units=Math.floor(Math.min(100/buy.ask,buy.askSize,sell.bidSize,buy.bidSize)*1e8)/1e8;
  if (!units) throw Error('Skipped · insufficient displayed depth.');
  const gross=(sell.bid-buy.ask)*units;
  const turnover=(sell.bid+buy.ask)*units;
  const fees=turnover*feePct/100, slip=turnover*slipPct/100;
  const risk=(buy.bid-buy.ask)*units-(buy.ask+buy.bid)*units*(feePct+slipPct)/100;
  return {buy,sell,units,gross,fees,slip,net:gross-fees-slip,risk};
}

export async function scanBooks(feePct:number, slipPct:number) {
  if (![feePct,slipPct].every(x=>Number.isFinite(x)&&x>=0&&x<=100))
    throw Error('Enter a fee and slippage percentage from 0 to 100.');
  const [a,b]=await Promise.all([read('Coinbase'), read('Bitstamp')]);
  const at=Date.now();
  if ([a,b].some(q=>at-q.at>30000 || q.at>at+2000)) throw Error('Skipped · stale quote or clock mismatch. Refresh both books.');
  if (Math.abs(a.at-b.at)>5000) throw Error('Skipped · snapshots are more than 5 seconds apart.');
  const paths=[pair(a,b,feePct,slipPct),pair(b,a,feePct,slipPct)].sort((x,y)=>y.net-x.net);
  return {at,feePct,slipPct,paths};
}
export type Scan = Awaited<ReturnType<typeof scanBooks>>;
