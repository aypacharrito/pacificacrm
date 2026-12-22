export type CallPlan = {
  customer: string; phone: string; agency: string; license: string; start: string; from: string; until: string;
  days: string[]; market: string; amount: string; bid: string; tested: boolean; identity: boolean;
};
export const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const markets = ['Los Angeles', 'California'];
export const headlines = ['Compare Auto Insurance Quotes', 'Talk Through Two Quotes', 'Call For An Auto Quote Review', 'Compare Limits And Deductibles'];
export const terms = ['compare auto insurance quotes', 'compare car insurance quotes', 'auto insurance quote help'];
export const exclude = ['claims', 'file a claim', 'make a payment', 'customer service', 'jobs', 'roadside assistance'];
export const script = 'Two quotes for the same car?\nCompare the coverage limits and deductibles side by side.\nCall for help reading both quotes.';
export function descriptions(plan: CallPlan) {
  return [plan.agency + ' · CA Lic. ' + plan.license + '. Call for auto quote help.',
    'Compare the limits and deductibles on two auto quotes with an agent.'];
}
export function finishDate(start: string) {
  const ms = Date.parse(start + 'T00:00:00Z');
  return Number.isFinite(ms) ? new Date(ms + 6 * 86400000).toISOString().slice(0,10) : '';
}
export function pacificDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  return ['year','month','day'].map(type=>parts.find(p=>p.type===type)?.value).join('-');
}
export function cents(value: string) {
  return typeof value === 'string' && /^\d{1,6}(\.\d{1,2})?$/.test(value) ? Math.round(Number(value)*100) : 0;
}
export function issue(p: CallPlan, today = pacificDate()) {
  if (!p || !['customer','agency','license','start','from','until','market','amount','bid'].every(k=>typeof p[k as keyof CallPlan]==='string')) return 'Complete the campaign details.';
  if (!/^\d{10}$/.test(p.customer)) return 'Enter the 10 digits of the Google Ads customer number.';
  if (typeof p.phone!=='string'||!/^\+1[2-9]\d{9}$/.test(p.phone)) return 'Check the website phone number.';
  if (!/^[a-zA-Z][a-zA-Z .,‘’'&-]{2,51}$/.test(p.agency) || !/^[A-Z0-9]{6,10}$/.test(p.license) ||
      descriptions(p)[0].length>90 || !/insurance/i.test(p.agency)) return 'Check the licensed name, including Insurance, and the California license number.';
  if (!markets.includes(p.market)) return 'Choose the area you can serve.';
  const date = Date.parse(p.start + 'T00:00:00Z');
  if (!/^\d{4}-\d\d-\d\d$/.test(p.start) || !Number.isFinite(date) || new Date(date).toISOString().slice(0,10)!==p.start || p.start<=today)
    return 'Choose a future start date in Pacific time.';
  if (!Array.isArray(p.days) || !p.days.length || p.days.length>7 || new Set(p.days).size!==p.days.length || !p.days.every(d=>weekdays.includes(d)) ||
      ![p.from,p.until].every(s=>/^([01]\d|2[0-3]):(00|15|30|45)$/.test(s)) || p.from>=p.until)
    return 'Choose staffed days and daytime hours in 15-minute increments.';
  if (!cents(p.amount) || !cents(p.bid) || cents(p.bid)>cents(p.amount)) return 'Set a total budget and a maximum click bid in USD.';
  if (p.tested!==true || p.identity!==true) return 'Confirm a test call and your authority to advertise before requesting validation.';
  return '';
}
export function approvalText(p: CallPlan) {
  return 'LAUNCH ' + p.customer.slice(-4) + ' $' + (cents(p.amount)/100).toFixed(2);
}
export type Review = {plan: CallPlan; ticket: string; expires: number; name: string; location: string};
export type Receipt = {stage:'pending'|'submitted'|'unknown'; name:string; at:number; id?:string; ending:string; amount:string; start:string; end:string};
export type LineInfo = {route:'outside'|'assigned'|'incomplete'|'unknown'; answered?:number; missed?:number};
export type Pilot = {phone:string; url:string; name:string; license?:string; line:LineInfo; receipt?:Receipt};
