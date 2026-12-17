/**
 * Inbound route: one public offer page per workspace (English at /go/<slug>, Spanish at /go/<slug>/es), plus
 * calls and texts to the workspace number. Every inbound contact keeps an `attribution` record saying how it arrived
 * (web form, call or text), from where (UTM source, referring site, or "Unattributed"), for which offer and in which
 * language. Reports read the same records back, so a lead's later stage and outcome show up per route.
 */

export const inboundOffers = ["auto-renewal"] as const;
export type InboundOffer = typeof inboundOffers[number];
export type InboundLanguage = "en" | "es";
export type InboundChannel = "web" | "call" | "text";

export type InboundPage = {
  id: string;
  slug: string;
  offer: InboundOffer;
  enabled: boolean;
  licenseNumber: string;
  createdAt: string;
  updatedAt: string;
};
export type InboundState = { pages: InboundPage[] };

/** What the public page needs, kept in its own key so a page view never opens the workspace. */
export type PublicInboundPage = {
  workspaceId: string;
  pageId: string;
  slug: string;
  offer: InboundOffer;
  business: string;
  phone: string;
  textReady: boolean;
  licenseNumber: string;
  enabled: boolean;
};

export type InboundAttribution = {
  channel: InboundChannel;
  source: string;
  medium: string;
  campaign: string;
  referrer: string;
  offer: InboundOffer | "";
  page: string;
  language: InboundLanguage | "";
  heardAbout: string;
  firstAt: string;
};

export const UNATTRIBUTED = "Unattributed";

const RESERVED = new Set(["es", "en", "admin", "api", "login", "pacifica", "dashboard", "new", "edit", "settings"]);
export function cleanSlug(value: unknown) {
  return String(value || "").trim().toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/g, "");
}
export function validSlug(slug: string) { return /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug) && !RESERVED.has(slug); }
export function cleanLicense(value: unknown) { return String(value || "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 20); }

export function cleanInboundState(value: unknown): InboundState {
  const raw = value && typeof value === "object" ? value as Partial<InboundState> : {};
  const pages = Array.isArray(raw.pages) ? raw.pages.filter((page): page is InboundPage => Boolean(page) && typeof page.id === "string" && validSlug(String(page.slug)) && inboundOffers.includes(page.offer as InboundOffer)).map(page => ({
    id: page.id.slice(0, 80), slug: page.slug, offer: page.offer, enabled: page.enabled !== false, licenseNumber: cleanLicense(page.licenseNumber),
    createdAt: String(page.createdAt || ""), updatedAt: String(page.updatedAt || ""),
  })).slice(0, 10) : [];
  return { pages };
}

/* ------------------------------------------------------------------ copy */

type OfferCopy = {
  title: string; headline: string; lead: string; points: string[]; promise: string;
  call: string; text: string; formTitle: string; formNote: string; submit: string; sending: string;
  thanksTitle: string; thanks: string; switchLabel: string; keyword: string;
  labels: Record<"name" | "phone" | "email" | "zip" | "carrier" | "renewalDate" | "reason" | "language" | "contactBy" | "heardAbout" | "details" | "optional", string>;
  reasons: string[]; contactBy: string[]; heardAbout: string[];
  consent: (business: string) => string; textConsent: (business: string) => string;
  fine: string; license: string; privacy: string;
};

const heardAboutEn = ["Google search", "Google Maps", "Instagram or Facebook", "TikTok", "YouTube", "Friend or family", "A business referred me", "I'm already a client", "Other"];
const heardAboutEs = ["Búsqueda en Google", "Google Maps", "Instagram o Facebook", "TikTok", "YouTube", "Un amigo o familiar", "Me recomendó un negocio", "Ya soy cliente", "Otro"];

export const offerCopy: Record<InboundOffer, Record<InboundLanguage, OfferCopy>> = {
  "auto-renewal": {
    en: {
      title: "Auto renewal review",
      headline: "Did your car insurance go up at renewal?",
      lead: "Send us your renewal and we'll go through it with you: what changed, what you're paying for, and whether another option fits better.",
      points: ["A licensed agent reviews it with you, in English or Spanish", "We compare options from the carriers we're appointed with", "No cost and no obligation. If your current policy is the best fit, we'll tell you"],
      promise: "We reply during business hours, usually the same day.",
      call: "Call us", text: "Text us",
      formTitle: "Request a review", formNote: "Takes about a minute. Have your renewal notice handy if you can.",
      submit: "Request my review", sending: "Sending…",
      thanksTitle: "Thank you. We have your request.",
      thanks: "A licensed agent will contact you the way you asked. Nothing changes on your current policy until you decide.",
      switchLabel: "Español", keyword: "REVIEW",
      labels: { name: "Full name", phone: "Mobile phone", email: "Email", zip: "ZIP code", carrier: "Current insurance company", renewalDate: "Renewal date", reason: "What's going on?", language: "Preferred language", contactBy: "Best way to reach you", heardAbout: "How did you hear about us?", details: "Anything else we should know?", optional: "optional" },
      reasons: ["My renewal price went up", "My renewal is coming up", "I'm buying or changing a car", "I need coverage now", "Something else"],
      contactBy: ["Call me", "Text me", "Email me"],
      heardAbout: heardAboutEn,
      consent: business => `I ask ${business} to contact me about this request by phone or email.`,
      textConsent: business => `${business} may also text me about this request. Message and data rates may apply. Reply STOP to stop.`,
      fine: "Consent isn't required to buy anything. Don't enter a Social Security number, driver's license number or payment details here.",
      license: "Licensed insurance agency · CA license", privacy: "Privacy",
    },
    es: {
      title: "Revisión de renovación de auto",
      headline: "¿Subió tu seguro de auto al renovar?",
      lead: "Mándanos tu renovación y la revisamos contigo: qué cambió, qué estás pagando y si otra opción te conviene más.",
      points: ["Un agente con licencia la revisa contigo, en español o en inglés", "Comparamos opciones de las aseguradoras con las que trabajamos", "Sin costo y sin compromiso. Si tu póliza actual es la mejor opción, te lo decimos"],
      promise: "Respondemos en horario de oficina, normalmente el mismo día.",
      call: "Llámanos", text: "Mándanos un texto",
      formTitle: "Pide tu revisión", formNote: "Toma como un minuto. Ten a la mano tu aviso de renovación si puedes.",
      submit: "Pedir mi revisión", sending: "Enviando…",
      thanksTitle: "Gracias. Recibimos tu solicitud.",
      thanks: "Un agente con licencia se comunicará contigo como lo pediste. Tu póliza actual no cambia hasta que tú decidas.",
      switchLabel: "English", keyword: "REVISION",
      labels: { name: "Nombre completo", phone: "Celular", email: "Correo electrónico", zip: "Código postal", carrier: "Aseguradora actual", renewalDate: "Fecha de renovación", reason: "¿Qué está pasando?", language: "Idioma preferido", contactBy: "¿Cómo te contactamos?", heardAbout: "¿Cómo supiste de nosotros?", details: "¿Algo más que debamos saber?", optional: "opcional" },
      reasons: ["Me subió el precio al renovar", "Ya viene mi renovación", "Voy a comprar o cambiar de carro", "Necesito seguro ya", "Otra cosa"],
      contactBy: ["Llámame", "Mándame un texto", "Mándame un correo"],
      heardAbout: heardAboutEs,
      consent: business => `Pido que ${business} me contacte sobre esta solicitud por teléfono o correo electrónico.`,
      textConsent: business => `${business} también puede mandarme mensajes de texto sobre esta solicitud. Pueden aplicar tarifas de mensajes y datos. Responde STOP para cancelar.`,
      fine: "No necesitas dar tu consentimiento para comprar nada. No escribas aquí tu número de Seguro Social, de licencia de manejo ni datos de pago.",
      license: "Agencia de seguros con licencia · Licencia de CA", privacy: "Privacidad",
    },
  },
};

/** English labels saved on the contact, whatever language the visitor used, so reports group them together. */
function toEnglish(offer: InboundOffer, list: "reasons" | "contactBy" | "heardAbout", value: string) {
  const en = offerCopy[offer].en[list], es = offerCopy[offer].es[list];
  const index = en.indexOf(value) >= 0 ? en.indexOf(value) : es.indexOf(value);
  return index >= 0 ? en[index] : "";
}

/* ----------------------------------------------------------- attribution */

const clip = (value: unknown, max = 80) => String(value ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, max);
const tag = (value: unknown) => clip(value, 80).replace(/[^\p{L}\p{N} ._+:/-]/gu, "");

export function referrerHost(value: unknown) {
  try { const url = new URL(String(value || "")); return /^https?:$/.test(url.protocol) ? url.hostname.replace(/^www\./, "").toLowerCase().slice(0, 100) : ""; } catch { return ""; }
}

const KNOWN: Array<[RegExp, string]> = [
  [/(^|\.)google\./, "Google"], [/(^|\.)bing\.com$/, "Bing"], [/(^|\.)(facebook|fb)\.com$|(^|\.)instagram\.com$|^l\.facebook\.com$|^lm\.facebook\.com$/, "Facebook / Instagram"],
  [/(^|\.)tiktok\.com$/, "TikTok"], [/(^|\.)youtube\.com$|^youtu\.be$/, "YouTube"], [/(^|\.)yelp\.com$/, "Yelp"], [/(^|\.)nextdoor\.com$/, "Nextdoor"],
  [/(^|\.)chatgpt\.com$|(^|\.)openai\.com$|(^|\.)perplexity\.ai$|(^|\.)claude\.ai$|(^|\.)gemini\.google\.com$/, "AI assistant"],
];
export function sourceFromHost(host: string) { for (const [pattern, name] of KNOWN) if (pattern.test(host)) return name; return host; }

/**
 * Technical source of a web visit: UTM tags win, then the referring site, then "Unattributed".
 * The visitor's own answer ("How did you hear about us?") is kept separately and never overwrites it.
 */
export function webAttribution(raw: Record<string, unknown>, page: Pick<PublicInboundPage, "slug" | "offer">, language: InboundLanguage, heardAbout: string, now: Date): InboundAttribution {
  const utm = raw && typeof raw.utm === "object" && raw.utm ? raw.utm as Record<string, unknown> : {};
  const host = referrerHost(raw.referrer);
  const ownHost = host.endsWith("pacificacrm.com") || host === "localhost";
  const source = tag(utm.source) || (host && !ownHost ? sourceFromHost(host) : "") || UNATTRIBUTED;
  return {
    channel: "web", source, medium: tag(utm.medium) || (host && !ownHost ? "referral" : ""), campaign: tag(utm.campaign),
    referrer: ownHost ? "" : host, offer: page.offer, page: page.slug, language, heardAbout, firstAt: now.toISOString(),
  };
}

/** A text that opens with the page's keyword came from the page's "Text us" button. */
export function textKeywordAttribution(body: string): Pick<InboundAttribution, "offer" | "language"> | null {
  const first = body.trim().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/[\s.,!:;-]+/)[0]?.toUpperCase() || "";
  for (const offer of inboundOffers) for (const language of ["en", "es"] as const) if (first === offerCopy[offer][language].keyword) return { offer, language };
  return null;
}

export function bareAttribution(channel: InboundChannel, now: Date, extra: Partial<InboundAttribution> = {}): InboundAttribution {
  return { channel, source: UNATTRIBUTED, medium: "", campaign: "", referrer: "", offer: "", page: "", language: "", heardAbout: "", firstAt: now.toISOString(), ...extra };
}

/* ----------------------------------------------------------- web request */

export type InboundRequest = {
  name: string; phone: string; email: string; zip: string; carrier: string; renewalDate: string; reason: string;
  language: InboundLanguage; contactBy: string; heardAbout: string; details: string; textOk: boolean;
};

export function cleanInboundRequest(raw: Record<string, unknown>, offer: InboundOffer, pageLanguage: InboundLanguage, now = new Date()): InboundRequest {
  const es = pageLanguage === "es";
  const name = clip(raw.name, 100), phone = String(raw.phone || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""), email = clip(raw.email, 180).toLowerCase(), zip = clip(raw.zip, 10);
  if (raw.permission !== true) throw Error(es ? "Confirma que quieres que te contactemos." : "Confirm that you want us to contact you.");
  if (name.length < 2) throw Error(es ? "Escribe tu nombre." : "Enter your name.");
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(phone)) throw Error(es ? "Escribe un número de teléfono de 10 dígitos." : "Enter a 10-digit US phone number.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Error(es ? "Revisa el correo electrónico." : "Check the email address.");
  if (!/^\d{5}$/.test(zip)) throw Error(es ? "Escribe un código postal de 5 dígitos." : "Enter a five-digit ZIP code.");
  const renewalDate = clip(raw.renewalDate, 10);
  if (renewalDate) {
    const time = Date.parse(renewalDate + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(renewalDate) || !Number.isFinite(time) || time < now.getTime() - 120 * 86400000 || time > now.getTime() + 400 * 86400000)
      throw Error(es ? "Revisa la fecha de renovación o déjala en blanco." : "Check the renewal date, or leave it blank.");
  }
  const contactBy = toEnglish(offer, "contactBy", clip(raw.contactBy)) || "Call me";
  const textOk = raw.textOk === true;
  return {
    name, phone, email, zip, carrier: clip(raw.carrier, 80), renewalDate, reason: toEnglish(offer, "reasons", clip(raw.reason)),
    language: raw.language === "es" ? "es" : raw.language === "en" ? "en" : pageLanguage,
    contactBy: contactBy === "Text me" && !textOk ? "Call me" : contactBy,
    heardAbout: toEnglish(offer, "heardAbout", clip(raw.heardAbout)), details: clip(raw.details, 1200), textOk,
  };
}

/** A contact id like the rest of the CRM uses (1 to 2^48). Works on the server and in the browser. */
function newLeadId() { const [high, low] = globalThis.crypto.getRandomValues(new Uint32Array(2)); return (high % 65536) * 4294967296 + low + 1; }

export const digits10 = (value: unknown) => String(value || "").replace(/\D/g, "").slice(-10);

type Lead = Record<string, unknown>;
type Workspace = { leads: unknown[]; profile: { businessName?: string } };

function requestNote(request: InboundRequest, offer: InboundOffer, attribution: InboundAttribution) {
  return [
    `Inbound request: ${offerCopy[offer].en.title}`,
    request.reason && `What's going on: ${request.reason}`,
    request.carrier && `Current company: ${request.carrier}`,
    request.renewalDate && `Renewal date: ${request.renewalDate}`,
    `Prefers: ${request.language === "es" ? "Spanish" : "English"} · ${request.contactBy}`,
    `Came from: ${attribution.source}${attribution.campaign ? ` · ${attribution.campaign}` : ""}${request.heardAbout ? ` · told us "${request.heardAbout}"` : ""}`,
    request.details && `Their note: ${request.details}`,
  ].filter(Boolean).join("\n");
}

/**
 * Saves a web request: an existing contact with the same phone (or email) gets the request added to its notes and
 * keeps its first attribution; anybody else becomes a new contact. Returns the contact id.
 */
export function applyInboundRequest<W extends Workspace>(workspace: W, request: InboundRequest, page: Pick<PublicInboundPage, "slug" | "offer" | "business">, attribution: InboundAttribution, now: Date): { workspace: W; leadId: number; created: boolean } {
  const at = now.toISOString(), note = requestNote(request, page.offer, attribution);
  const consent = `${offerCopy[page.offer][request.language].consent(page.business)}${request.textOk ? ` ${offerCopy[page.offer][request.language].textConsent(page.business)}` : ""}`;
  const fields: Record<string, string> = {
    "Offer": offerCopy[page.offer].en.title, "Preferred language": request.language === "es" ? "Spanish" : "English", "Best way to reach": request.contactBy,
    "Came from": attribution.source, ...(attribution.campaign ? { "Campaign": attribution.campaign } : {}), ...(request.heardAbout ? { "Told us they found us through": request.heardAbout } : {}),
    ...(request.reason ? { "What's going on": request.reason } : {}), ...(request.carrier ? { "Current company": request.carrier } : {}), ...(request.renewalDate ? { "Renewal date": request.renewalDate } : {}),
    "Contact request": consent, "Requested at": at,
  };
  const leads = workspace.leads as Lead[];
  const match = leads.find(lead => !lead.deletedAt && (digits10(lead.phone) === request.phone || (request.email && String(lead.email || "").toLowerCase() === request.email)));
  if (match) {
    const id = Number(match.id);
    const updated = leads.map(lead => lead !== match ? lead : {
      ...lead,
      notes: [note, String(lead.notes || "")].filter(Boolean).join("\n\n").slice(0, 20000),
      email: lead.email || request.email, zip: lead.zip || request.zip,
      extraFields: { ...(lead.extraFields && typeof lead.extraFields === "object" ? lead.extraFields as Record<string, string> : {}), ...fields },
      attribution: lead.attribution || attribution, inboundAt: at, lastInboundAt: at, followUp: at,
      ...(request.textOk && !lead.smsOptOut ? { smsConsent: true } : {}),
      ...(lead.stage === "Closed" && lead.outcome !== "Sold / Won" && !lead.doNotCall ? { stage: "New lead", status: "Ready", outcome: "Not contacted" } : {}),
    });
    return { workspace: { ...workspace, leads: updated }, leadId: id, created: false };
  }
  const id = newLeadId();
  const lead: Lead = {
    id, name: request.name, phone: request.phone, email: request.email, city: "", zip: request.zip, address: "", state: "CA",
    status: "Ready", stage: "New lead", outcome: "Not contacted", notes: note, followUp: at, doNotCall: false, lastContact: "Never",
    line: "home-auto", source: `Website · ${offerCopy[page.offer].en.title}`, leadCost: 0, product: "Auto insurance", sourceDisposition: "New",
    importedAt: at, received: at, inboundAt: at, lastInboundAt: at, vendorId: "", vin: "", vehicle: "",
    smsConsent: request.textOk, emailConsent: Boolean(request.email), automationEnabled: false, automationStatus: "replied", automationUpdatedAt: at,
    extraFields: fields, attribution,
  };
  return { workspace: { ...workspace, leads: [lead, ...leads] }, leadId: id, created: true };
}

/**
 * A call to the workspace number. Unknown callers become a contact ("Inbound call · 1234") so the call can be followed
 * up and reported; known contacts only get the time of the call. Anonymous and non-US numbers are left alone.
 */
export function applyInboundCall<W extends Workspace>(workspace: W, from: string, answered: boolean, now: Date): { workspace: W; created: boolean } {
  const phone = String(from || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(phone)) return { workspace, created: false };
  const at = now.toISOString(), leads = workspace.leads as Lead[];
  const match = leads.find(lead => !lead.deletedAt && digits10(lead.phone) === phone);
  if (match) {
    if (match.lastInboundCallAt && now.getTime() - Date.parse(String(match.lastInboundCallAt)) < 60_000) return { workspace, created: false };
    return { workspace: { ...workspace, leads: leads.map(lead => lead === match ? { ...lead, lastInboundCallAt: at } : lead) }, created: false };
  }
  const lead: Lead = {
    id: newLeadId(), name: `Inbound call · ${phone.slice(-4)}`, phone, email: "", city: "", status: "Ready", stage: "New lead",
    outcome: "Not contacted", notes: answered ? "Created automatically from an inbound call." : "Created automatically from a missed inbound call. Call them back.",
    followUp: answered ? "" : at, doNotCall: false, lastContact: answered ? "Inbound call answered" : "Missed inbound call", line: "home-auto",
    source: "Inbound call", leadCost: 0, product: "Inbound inquiry", sourceDisposition: "New", importedAt: at, received: at, inboundAt: at,
    lastInboundCallAt: at, smsConsent: false, emailConsent: false, automationEnabled: false, automationStatus: "replied", automationUpdatedAt: at,
    attribution: bareAttribution("call", now),
  };
  return { workspace: { ...workspace, leads: [lead, ...leads] }, created: true };
}

/* --------------------------------------------------------------- reports */

export type ReportLead = {
  id: number; name: string; phone: string; stage: string; outcome: string; source?: string; deletedAt?: string;
  received?: string; importedAt?: string; inboundAt?: string; attribution?: Partial<InboundAttribution>;
  communications?: Array<{ direction?: string; sentAt?: string; channel?: string }>; quoteRequests?: unknown[]; closedRevenue?: number;
};
export type ReportCall = { phone: string; startedAt: string; direction?: string };

export type InboundRow = { key: string; channel: InboundChannel; source: string; leads: number; reached: number; quoted: number; won: number; medianMinutes: number | null };
export type InboundItem = { id: number; name: string; route: string; at: string; minutes: number | null; stage: string; outcome: string };
export type InboundSummary = { rows: InboundRow[]; recent: InboundItem[]; total: number; reached: number; quoted: number; won: number; waiting: number; medianMinutes: number | null };

export const channelLabel: Record<InboundChannel, string> = { web: "Web request", call: "Call", text: "Text" };

/** Old inbound-text contacts predate attribution; they still count, as unattributed texts. */
export function leadAttribution(lead: ReportLead): Partial<InboundAttribution> | null {
  if (lead.attribution && typeof lead.attribution === "object" && lead.attribution.channel) return lead.attribution;
  if (lead.source === "Inbound SMS") return { channel: "text", source: UNATTRIBUTED, firstAt: lead.received || lead.importedAt || "" };
  if (lead.source === "Inbound call") return { channel: "call", source: UNATTRIBUTED, firstAt: lead.received || lead.importedAt || "" };
  return null;
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), middle = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
}

/** Minutes from the inquiry to the first outgoing text, email or call, or null when nobody has answered yet. */
export function firstResponseMinutes(lead: ReportLead, calls: ReportCall[], since: number) {
  const outbound = [
    ...(lead.communications || []).filter(item => item.direction === "outbound").map(item => Date.parse(String(item.sentAt || ""))),
    ...calls.filter(call => call.direction !== "inbound" && digits10(call.phone) === digits10(lead.phone)).map(call => Date.parse(call.startedAt)),
  ].filter(time => Number.isFinite(time) && time >= since - 60_000).sort((a, b) => a - b);
  return outbound.length ? Math.max(0, (outbound[0] - since) / 60000) : null;
}

export function inboundSummary(leads: ReportLead[], calls: ReportCall[], now = Date.now(), days = 30): InboundSummary {
  const from = now - days * 86400000, rows = new Map<string, InboundRow & { times: number[] }>(), recent: InboundItem[] = [], allTimes: number[] = [];
  let total = 0, reached = 0, quoted = 0, won = 0, waiting = 0;
  for (const lead of leads) {
    if (lead.deletedAt) continue;
    const attribution = leadAttribution(lead);
    if (!attribution) continue;
    const at = Date.parse(String(attribution.firstAt || lead.inboundAt || lead.received || ""));
    if (!Number.isFinite(at) || at < from || at > now + 60_000) continue;
    const channel = (attribution.channel || "web") as InboundChannel, source = attribution.source || UNATTRIBUTED;
    const minutes = firstResponseMinutes(lead, calls, at);
    const isWon = lead.outcome === "Sold / Won";
    const isReached = minutes !== null || !["Not contacted", "", undefined].includes(lead.outcome) || isWon;
    const isQuoted = isWon || lead.stage === "Quoted" || (Array.isArray(lead.quoteRequests) && lead.quoteRequests.length > 0);
    const key = `${channel}:${source}`;
    const row = rows.get(key) || { key, channel, source, leads: 0, reached: 0, quoted: 0, won: 0, medianMinutes: null, times: [] };
    row.leads++; total++;
    if (isReached) { row.reached++; reached++; } else waiting++;
    if (isQuoted) { row.quoted++; quoted++; }
    if (isWon) { row.won++; won++; }
    if (minutes !== null) { row.times.push(minutes); allTimes.push(minutes); }
    rows.set(key, row);
    recent.push({ id: lead.id, name: lead.name, route: `${channelLabel[channel]} · ${source}`, at: new Date(at).toISOString(), minutes: minutes === null ? null : Math.round(minutes), stage: lead.stage, outcome: lead.outcome });
  }
  return {
    rows: [...rows.values()].map(({ times, ...row }) => ({ ...row, medianMinutes: median(times) })).sort((a, b) => b.leads - a.leads || a.key.localeCompare(b.key)),
    recent: recent.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12), total, reached, quoted, won, waiting, medianMinutes: median(allTimes),
  };
}

/* ------------------------------------------------------------ page stats */

export const pageEvents = ["view", "call", "text", "request"] as const;
export type PageEvent = typeof pageEvents[number];
export const statsKey = (workspaceId: string, pageId: string) => `pacifica:v1:inbound:stats:${workspaceId}:${pageId}`;
export const slugKey = (slug: string) => `pacifica:v1:inbound:slug:${slug}`;
export const statsField = (now: Date, event: PageEvent, language: InboundLanguage) => `${now.toISOString().slice(0, 10)}:${event}:${language}`;

export type PageStats = Record<PageEvent, number> & { es: number };
/** Sums the last `days` days of a page's counters (HGETALL reply as a flat array or object). */
export function sumPageStats(raw: unknown, now = Date.now(), days = 30): PageStats {
  const totals: PageStats = { view: 0, call: 0, text: 0, request: 0, es: 0 };
  const entries: Array<[string, unknown]> = Array.isArray(raw) ? Array.from({ length: Math.floor(raw.length / 2) }, (_, i) => [String(raw[i * 2]), raw[i * 2 + 1]]) : raw && typeof raw === "object" ? Object.entries(raw) : [];
  const first = new Date(now - (days - 1) * 86400000).toISOString().slice(0, 10);
  for (const [field, value] of entries) {
    const [day, event, language] = field.split(":");
    if (!day || day < first || !pageEvents.includes(event as PageEvent)) continue;
    const count = Math.max(0, Number(value) || 0);
    totals[event as PageEvent] += count;
    if (event === "view" && language === "es") totals.es += count;
  }
  return totals;
}
