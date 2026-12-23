/* Stars: Pacifica's extensions for Cove, like skills and plugins in Claude and ChatGPT.
 * STAR = Skills, Tools, Automations, Rules.
 *  - Skill: know-how Cove follows when a request matches it ("quote follow-up", or the Star's name).
 *  - Tool: one of Cove's built-in abilities (drafts, contact changes, calendar, ...). Turning one off means Cove can't use it.
 *  - Automation: a request Cove runs on a schedule. The answer lands on the follow-ups board; nothing is sent on its own.
 *  - Rule: a standing instruction Cove follows on every request.
 * Shared by the browser and the server. Stars are owner-written text: Cove treats them as the owner's instructions,
 * but they can never switch off Pacifica's own safety checks (review before sending, consent, no binding or paying). */

export const starKinds = ['skill', 'tool', 'automation', 'rule'] as const;
export type StarKind = typeof starKinds[number];

export const starTools = ['browser', 'drafts', 'contacts', 'calendar', 'followups', 'settings', 'pc', 'apps', 'carriers', 'links'] as const;
export type StarTool = typeof starTools[number];

export type StarSchedule = {
  /** Days of the week it runs, 0 = Sunday. */
  days: number[];
  /** Local time, 'HH:mm'. */
  time: string;
};

export type Star = {
  id: string;
  kind: StarKind;
  name: string;
  summary: string;
  /** What Cove should do (skills, automations, rules). Empty for tools. */
  instructions: string;
  /** Skills: words or phrases that bring this skill in, comma separated. */
  trigger: string;
  schedule?: StarSchedule;
  tool?: StarTool;
  /** Skills and automations that work in David's Chrome tabs through Pacifica for Chrome. */
  browser?: boolean;
  enabled: boolean;
  /** 'library' when added from Pacifica's library, 'cove' when Cove made it from a request, otherwise 'custom'. */
  source: 'library' | 'custom' | 'cove' | 'built-in';
  libraryId?: string;
  /** Automations: the scheduled slot ('YYYY-MM-DDTHH:mm', local) that last ran, so two devices never run it twice. */
  lastRun?: string;
  createdAt: number;
  updatedAt: number;
};

export const STAR_LIMITS = {name: 60, summary: 160, instructions: 2000, trigger: 200, stars: 60};
export const starKindLabel: Record<StarKind, string> = {skill: 'Skill', tool: 'Tool', automation: 'Automation', rule: 'Rule'};
export const starKindPlural: Record<StarKind, string> = {skill: 'Skills', tool: 'Tools', automation: 'Automations', rule: 'Rules'};

/* ---------- Tools: Cove's real abilities, always listed, on unless the owner turns one off ---------- */

export const toolStars: Record<StarTool, {name: string; summary: string}> = {
  browser: {name: 'Your browser', summary: 'With Pacifica for Chrome, Cove reads your tabs and works in them. It asks before acting on a site and before anything is submitted.'},
  drafts: {name: 'Texts & emails', summary: 'Cove writes text and email drafts. You review the message and recipients and press Send.'},
  contacts: {name: 'Contact changes', summary: 'Cove suggests contact updates and new contacts from photos or PDFs. Each one waits for Apply.'},
  calendar: {name: 'Calendar', summary: 'Cove sets up meetings and Google Meet calls for you to Save.'},
  followups: {name: 'Follow-ups', summary: 'Cove adds reminders and follow-ups it finds in your requests to the board.'},
  settings: {name: 'Pacifica settings', summary: 'Cove proposes settings and outreach-rule changes for you to confirm.'},
  pc: {name: 'This PC', summary: 'On the Windows app, Cove searches files and uses Bedrock’s tools on your computer, asking first.'},
  apps: {name: 'Your apps', summary: 'On the Windows app, Cove works in one of your other programs at a time. It asks before using an app and before saving or sending. Ctrl+Alt+Backspace stops it.'},
  links: {name: 'Learn from links', summary: 'Send any video or page link. Cove saves the video on your PC, writes down the words, keeps what’s useful in Research and uses it later.'},
  carriers: {name: 'Carrier sign-in', summary: 'Cove opens the secure carrier sign-in form. Passwords never go through chat.'},
};

const toolId = (tool: StarTool) => 'tool-' + tool;

export function builtInTools(now = 0): Star[] {
  return starTools.map(tool => ({
    id: toolId(tool), kind: 'tool' as const, name: toolStars[tool].name, summary: toolStars[tool].summary, instructions: '', trigger: '',
    tool, enabled: true, source: 'built-in' as const, createdAt: now, updatedAt: now,
  }));
}

/* ---------- The library: ready-made Stars the owner can add with one click ---------- */

type LibraryStar = Pick<Star, 'kind' | 'name' | 'summary' | 'instructions' | 'trigger' | 'schedule' | 'browser'> & {libraryId: string};
const weekdays = [1, 2, 3, 4, 5];

export const starLibrary: LibraryStar[] = [
  {libraryId:'auto-quote-practice', kind:'skill', name:'Auto quote practice', trigger:'practice quotes, test quoting, quote routes, alta carriers',
    summary:'Check one coverage change at a time on a fictional BMW. Run locally in Home & Auto.',
    instructions:'Use local Practice. Alta groups Farmers and Bristol West with separate program evidence. Mercury uses AgentCenter and National General opens directly at natgenagency.com. Never submit test values to a carrier. A price alone cannot verify a quote. Open a named client only on one exact workspace match. Keep client identifiers out of practice.'},
  // Browser Stars: they work in David's Chrome tabs through Pacifica for Chrome.
  {libraryId: 'read-this-page', kind: 'skill', browser: true, name: 'Read this page', trigger: 'read this page, read my tab, what does this page say, summarize this page, read the page',
    summary: 'Reads the tab you’re on and pulls out names, dates, prices and what you need to do.',
    instructions: 'Read the tab David is looking at (the most recent web tab). Give the 3-6 facts that matter for an insurance agent: names, policy or quote numbers, dates, premiums and coverages, and anything that needs his action. Quote numbers and dates exactly. Don’t click anything.'},
  {libraryId: 'fill-carrier-quote', kind: 'skill', browser: true, name: 'Fill a carrier quote', trigger: 'fill the quote, fill out the quote, fill in the quote, start the quote on, quote on the carrier site, enter this client on',
    summary: 'Fills a carrier’s quote form in your tab from a client’s details and gets the quote.',
    instructions: 'Find the carrier tab David means (or the most recent carrier tab). Read the form, then fill only the fields you have facts for from his request or the client details he gives: name, date of birth, address, vehicles, drivers, coverages. If a sign-in page shows, use sign_in. Leave unknown fields empty and list them. Press Get quote when the form is complete. Only bind or buy when his request says to. Never type a license number, SSN or payment details unless he typed it in the request. End with what you filled, what you pressed and what is still empty.'},
  {libraryId: 'map-carrier-quote', kind: 'skill', browser: true, name: 'Map a carrier quote', trigger: 'map this quote, map the quote, learn this carrier, learn every step, go through the quote, train pacifica to quote, train cove',
    summary: 'Walks a finished quote in a carrier tab, page by page and site by site, and lists every box, option and button.',
    instructions: 'David has a finished quote open in a carrier tab. Carriers move a quote across websites (Farmers: Agency Dashboard → Apex → Alta; Bristol West quotes in Alta): follow the quote into each new tab or website. On every page, read the form and list the page title and website, then each box: its label, kind (text, dropdown, radio, checkbox, date), the options of each dropdown or radio group, and whether it is required. Move on only with the page’s own step links, tabs or Next/Continue. Never press bind, buy, pay, sign, submit, email, print, delete or cancel, and never change a value. Don’t write down what is typed in the boxes (names, dates of birth, license numbers, addresses). End with the pages in order and any page you couldn’t open. In the Pacifica Windows app, the same job is the carrier tab’s “Map a quote” button.'},
  {libraryId: 'compare-quote-tabs', kind: 'skill', browser: true, name: 'Compare quotes in my tabs', trigger: 'compare quotes, compare the quotes, compare my tabs, which quote is better, compare the carriers',
    summary: 'Reads every open carrier quote tab and lines them up: premium, term, deductibles, coverages.',
    instructions: 'List the tabs, read each carrier or quote page, and make a short comparison: carrier, total premium and term, monthly payment if shown, deductibles, liability limits and anything missing or different. Say which tabs you couldn’t read (for example a sign-in page). Don’t click anything except to switch tabs.'},
  {libraryId: 'lead-from-page', kind: 'skill', browser: true, name: 'Lead from a web page', trigger: 'add this lead, lead from this page, copy this lead, grab this lead',
    summary: 'Copies a lead’s details from a lead portal or web page so you can add them to Contacts.',
    instructions: 'Read the tab and pull out the lead’s name, phone, email, city, state, product of interest and any notes, exactly as shown. List them one per line so David can add the contact in Pacifica. Don’t click Accept, Claim or Buy on lead portals without his OK.'},
  {libraryId: 'browser-check-before-submit', kind: 'rule', name: 'Browser: stop before submit', trigger: '',
    summary: 'In your tabs, Cove fills and reads but you press the final button.',
    instructions: 'In the browser, fill forms and read pages, but stop before any final Submit, Get quote, Bind, Buy, Pay, Sign or Send and tell me it’s ready for me to press.'},
  {libraryId: 'browser-no-secrets', kind: 'rule', name: 'Browser: passwords from the vault', trigger: '',
    summary: 'Cove signs in with your saved passwords and never sees them. CAPTCHAs and codes are yours.',
    instructions: 'In the browser, sign in only with the sign_in tool (the extension fills my saved password; you never see it). Never type passwords, SSNs, license numbers, card or bank details yourself, and never try to get past a CAPTCHA or two-step code: tell me that step is mine and continue when I say it’s done.'},
  {libraryId: 'browser-lead-portal', kind: 'automation', browser: true, name: 'Lead portal check', schedule: {days: [1, 2, 3, 4, 5], time: '09:30'}, trigger: '',
    summary: 'Weekdays at 9:30: reads your open lead-portal tab and lists new leads.',
    instructions: 'Find my open lead portal tab (EverQuote, MediaAlpha, SmartFinancial, QuoteWizard or similar) and list the newest leads shown: name, product, city and when they came in. Only read; don’t click Accept, Claim or Buy.'},
  {libraryId: 'quote-follow-up', kind: 'skill', name: 'Quote follow-up', trigger: 'quote follow up, follow up on the quote, follow up on quote, quote follow-up',
    summary: 'A short, warm text to someone who got a quote and hasn’t answered.',
    instructions: 'Write a 1-2 sentence text. Mention the product they were quoted (auto, home, life...) and ask one easy question, like whether they had a chance to look or want to go over it on a quick call. No prices unless the owner gives them. No pressure words like "last chance" or "act now".'},
  {libraryId: 'renewal-check-in', kind: 'skill', name: 'Renewal check-in', trigger: 'renewal, renews, renewing, expiring policy',
    summary: 'Reach out before a policy renews and offer a free re-shop.',
    instructions: 'Use only a renewal date the client gave, that is on their dec page or on a quote they asked for. Say when it renews, offer to compare rates before then, and ask for a good time to talk. Never guess the carrier or premium.'},
  {libraryId: 'call-prep', kind: 'skill', name: 'Call prep', trigger: 'before my call, call prep, prep me, prepare for my call',
    summary: 'Before a call: who it is, the number, what happened last and one opening question.',
    instructions: 'Answer in at most 5 short lines: name, phone number, what they want or were quoted, the last contact and its outcome, then one opening question to start the call.'},
  {libraryId: 'inbox-sweep', kind: 'skill', name: 'Replies I owe', trigger: 'what haven’t i answered, replies i owe, who do i owe, unanswered',
    summary: 'Lists the emails, texts and calls that still need your reply, most important first.',
    instructions: 'List each one on its own line: who, what they need, and how long ago. Most important first. Leave out newsletters and automatic emails.'},
  {libraryId: 'morning-brief', kind: 'automation', name: 'Morning brief', schedule: {days: weekdays, time: '08:00'}, trigger: '',
    summary: 'Every weekday at 8: replies you owe, today’s meetings and deadlines.',
    instructions: 'Give me my morning brief: replies I owe, today’s meetings with their links, follow-ups due today and anything overdue. Keep it to 8 lines.'},
  {libraryId: 'stale-leads', kind: 'automation', name: 'Leads going cold', schedule: {days: [5], time: '15:00'}, trigger: '',
    summary: 'Fridays at 3: open leads with no contact in two weeks.',
    instructions: 'Which open leads have had no contact in 14 days or more? Rank the top 10 by how likely they are to buy and give one next step for each.'},
  {libraryId: 'renewals-week', kind: 'automation', name: 'Renewals this month', schedule: {days: [1], time: '09:00'}, trigger: '',
    summary: 'Mondays at 9: clients renewing in the next 30 days.',
    instructions: 'List clients whose policies renew in the next 30 days, soonest first, with the date and the next step for each.'},
  {libraryId: 'research-to-work', kind: 'automation', name: 'Put my research to work', schedule: {days: [1], time: '09:00'}, trigger: '',
    summary: 'Mondays at 9: turns what Cove learned from your links into three things to do this week.',
    instructions: 'Look at my saved research from the links I sent. Pick the ideas that fit my business best and give me three specific things to do this week, each with which video or page it came from. Leave out hype and anything risky for an insurance agency.'},
  {libraryId: 'review-first', kind: 'rule', name: 'Show me before it goes', trigger: '',
    summary: 'Every text and email is shown in full before it’s sent.',
    instructions: 'Always show the full message and who it goes to before anything is sent, then ask whether to send as written or edit first.'},
  {libraryId: 'never-sign', kind: 'rule', name: 'Never sign, bind or pay', trigger: '',
    summary: 'Cove prepares the paperwork; the last step is always yours.',
    instructions: 'Never sign, submit, bind, pay or order anything. Prepare it and tell me the last step is mine.'},
  {libraryId: 'quiet-hours', kind: 'rule', name: 'Quiet hours', trigger: '',
    summary: 'No texts to clients before 8 AM or after 8 PM their time.',
    instructions: 'Don’t suggest texting or calling clients before 8 AM or after 8 PM in their time zone. If a draft is ready outside those hours, say it should go out the next morning.'},
  {libraryId: 'their-language', kind: 'rule', name: 'Their language', trigger: '',
    summary: 'Write to each client in the language they use with you.',
    instructions: 'When a contact writes in Spanish (or another language), draft messages to them in that language, unless I ask otherwise.'},
  {libraryId: 'my-voice', kind: 'rule', name: 'Write like me', trigger: '',
    summary: 'Short, warm and direct. No corporate filler.',
    instructions: 'Write like me: short, warm and direct, no corporate filler and no emojis unless the client uses them.'},
];

/* ---------- Cleaning (everything from the browser, storage or the AI goes through here) ---------- */

const text = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/\u0000/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, max) : '';
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function cleanSchedule(raw: unknown): StarSchedule | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw as Partial<StarSchedule>;
  const days = Array.isArray(value.days) ? [...new Set(value.days.map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))].sort() : [];
  const time = String(value.time || '');
  return days.length && TIME.test(time) ? {days, time} : undefined;
}

export function newStarId() {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().replace(/-/g, '') : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return 's' + random.slice(0, 20);
}

/** Validates one Star. Returns null when it can't be used. Tools keep their built-in name and text. */
export function cleanStar(raw: unknown, now = Date.now()): Star | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<Star>;
  const id = text(value.id, 40);
  if (!/^[A-Za-z0-9_-]{4,40}$/.test(id) || !(starKinds as readonly string[]).includes(String(value.kind))) return null;
  const kind = value.kind as StarKind;
  const createdAt = Number.isFinite(value.createdAt) ? Number(value.createdAt) : now, updatedAt = Number.isFinite(value.updatedAt) ? Number(value.updatedAt) : now;
  if (kind === 'tool') {
    const tool = (starTools as readonly string[]).includes(String(value.tool)) ? value.tool as StarTool : null;
    if (!tool || id !== toolId(tool)) return null;
    return {...builtInTools(createdAt).find(star => star.tool === tool)!, enabled: value.enabled !== false, updatedAt};
  }
  const name = text(value.name, STAR_LIMITS.name), instructions = String(value.instructions ?? '').replace(/\u0000/g, '').trim().slice(0, STAR_LIMITS.instructions);
  if (!name || !instructions) return null;
  const schedule = kind === 'automation' ? cleanSchedule(value.schedule) : undefined;
  if (kind === 'automation' && !schedule) return null;
  const source = value.source === 'library' || value.source === 'cove' ? value.source : 'custom';
  const libraryId = source === 'library' && starLibrary.some(item => item.libraryId === value.libraryId) ? value.libraryId : undefined;
  return {
    id, kind, name, summary: text(value.summary, STAR_LIMITS.summary), instructions,
    trigger: kind === 'skill' ? text(value.trigger, STAR_LIMITS.trigger) : '',
    ...(schedule ? {schedule} : {}), ...((kind === 'skill' || kind === 'automation') && value.browser === true ? {browser: true} : {}),
    enabled: value.enabled !== false, source, ...(libraryId ? {libraryId} : {}),
    ...(kind === 'automation' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(String(value.lastRun || '')) ? {lastRun: String(value.lastRun)} : {}),
    createdAt, updatedAt,
  };
}

/** Cleans a whole list: unique ids, every built-in tool present exactly once, at most the limit of the owner's Stars. */
export function cleanStars(raw: unknown, now = Date.now()): Star[] {
  const rows = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>(), own: Star[] = [], tools = new Map<string, Star>();
  for (const row of rows) {
    const star = cleanStar(row, now);
    if (!star || seen.has(star.id)) continue;
    seen.add(star.id);
    if (star.kind === 'tool') tools.set(star.id, star); else own.push(star);
  }
  return [...builtInTools(0).map(star => tools.get(star.id) ?? star), ...own.slice(0, STAR_LIMITS.stars)];
}

/** A library Star as the owner's own copy. */
export function fromLibrary(libraryId: string, now = Date.now()): Star | null {
  const item = starLibrary.find(entry => entry.libraryId === libraryId);
  return item ? cleanStar({...item, id: newStarId(), enabled: true, source: 'library', createdAt: now, updatedAt: now}, now) : null;
}

export const toolEnabled = (stars: Star[], tool: StarTool) => stars.find(star => star.tool === tool)?.enabled !== false;

/* ---------- Using Stars in a request ---------- */

const fold = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '\'').replace(/\s+/g, ' ').trim();

/** Skills a request calls for: one of its trigger phrases, its name, or "/name" appears in the request. */
export function matchSkills(stars: Star[], prompt: string, limit = 3): Star[] {
  const said = ' ' + fold(prompt).replace(/[^a-z0-9'/ -]+/g, ' ') + ' ';
  return stars.filter(star => star.kind === 'skill' && star.enabled).filter(star => {
    const phrases = [star.name, ...star.trigger.split(',')].map(phrase => fold(phrase).replace(/[^a-z0-9'/ -]+/g, ' ').trim()).filter(phrase => phrase.length >= 3);
    return phrases.some(phrase => said.includes(' ' + phrase + ' ') || said.includes(' /' + phrase.replace(/ /g, '-') + ' '));
  }).slice(0, limit);
}

export type StarsForRequest = {instructions: string; used: Array<Pick<Star, 'id' | 'name' | 'kind'>>; off: StarTool[]};

/** What Cove is told about the owner's Stars for one request: rules always, matching skills, and the tools that are off. */
export function starsForRequest(stars: Star[], prompt: string, automation?: Star | null): StarsForRequest {
  const rules = stars.filter(star => star.kind === 'rule' && star.enabled).slice(0, 15);
  const skills = matchSkills(stars, prompt);
  const off = starTools.filter(tool => !toolEnabled(stars, tool));
  const parts: string[] = [];
  if (rules.length) parts.push('Owner rules (Stars; follow them on every request, unless one conflicts with Pacifica\'s safety limits above):\n' + rules.map(rule => `- ${rule.name}: ${rule.instructions.slice(0, 600)}`).join('\n'));
  if (skills.length) parts.push('Skills for this request (Stars the owner wrote; follow their steps):\n' + skills.map(skill => `## ${skill.name}\n${skill.instructions}`).join('\n\n'));
  if (automation) parts.push(`This request is the scheduled automation "${automation.name}". Nobody is watching live: answer so the owner can read it later, prepare drafts only, never claim anything was sent.`);
  if (off.length) parts.push('Tools the owner turned off (do not use them; if the request needs one, say it is off in Stars): ' + off.map(tool => toolStars[tool].name).join(', ') + '.');
  return {instructions: parts.join('\n\n'), used: [...rules, ...skills, ...(automation ? [automation] : [])].map(({id, name, kind}) => ({id, name, kind})), off};
}

/** Clears everything a turned-off tool would have produced, whatever the AI returned. */
export function enforceTools<T extends object>(result: T, off: StarTool[]): T {
  const out = result as Record<string, unknown>;
  for (const tool of off) {
    if (tool === 'drafts') { out.draft = ''; out.subject = ''; out.recipientIds = []; }
    if (tool === 'contacts') { out.actions = []; out.createLead = null; }
    if (tool === 'calendar') out.schedule = null;
    if (tool === 'followups') out.followUps = [];
    if (tool === 'settings') { out.coveChanges = []; out.covePlan = []; out.controlCommands = []; }
    if (tool === 'pc') out.fileSearch = null;
    if (tool === 'carriers') out.carrierLogin = null;
    if (tool === 'links') out.researchUsed = [];
  }
  return result;
}

/* ---------- Cove making a Star from a request ("from now on, never text after 7") ---------- */

export const newStarInstructions = 'Set newStar only when the owner asks you to make, save or add a Star, skill, automation or rule, or gives a standing instruction for the future ("from now on", "always", "never", "every Monday at 9"). Set browser to true for a skill or automation that works in David\'s Chrome tabs or on websites (Pacifica for Chrome), otherwise false. Use kind rule for standing instructions, skill for a reusable way of doing a kind of task (with trigger phrases the owner would say), automation for something to run on a schedule (days 0=Sunday..6=Saturday and time HH:mm, local). Write instructions in the owner\'s words, short and specific. Pacifica shows it for the owner to add; never say it was saved. Otherwise newStar is null.';

export const newStarSchema = {
  type: ['object', 'null'], additionalProperties: false, required: ['kind', 'name', 'summary', 'instructions', 'trigger', 'days', 'time', 'browser'],
  properties: {
    kind: {type: 'string', enum: ['skill', 'automation', 'rule']}, name: {type: 'string'}, summary: {type: 'string'}, instructions: {type: 'string'},
    trigger: {type: 'string'}, days: {type: 'array', items: {type: 'integer'}}, time: {type: 'string'}, browser: {type: 'boolean'},
  },
} as const;

const starWords = /\b(star|stars|skill|rule|automation|automate|from now on|always|never|every (day|morning|week|weekday|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|each (day|week|morning)|de ahora en adelante|siempre|nunca|cada)\b/i;

/** The AI's proposed Star, cleaned; only when the request was about a standing instruction or a Star. */
export function cleanProposedStar(raw: unknown, prompt: string, now = Date.now()): Star | null {
  if (!raw || typeof raw !== 'object' || !starWords.test(prompt)) return null;
  const value = raw as {kind?: string; name?: string; summary?: string; instructions?: string; trigger?: string; days?: unknown; time?: string; browser?: boolean};
  return cleanStar({id: newStarId(), kind: value.kind, name: value.name, summary: value.summary, instructions: value.instructions, trigger: value.trigger, browser: value.browser === true,
    schedule: {days: value.days, time: value.time}, enabled: true, source: 'cove', createdAt: now, updatedAt: now}, now);
}

/* ---------- Automations ---------- */

const pad = (value: number) => String(value).padStart(2, '0');
export const localSlot = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

/** The scheduled slot an automation should run for now, or null. Runs the same day up to `grace` after its time, once. */
export function dueSlot(star: Star, now = new Date(), grace = 6 * 3_600_000): string | null {
  if (star.kind !== 'automation' || !star.enabled || !star.schedule || !star.schedule.days.includes(now.getDay())) return null;
  const [hours, minutes] = star.schedule.time.split(':').map(Number);
  const at = new Date(now); at.setHours(hours, minutes, 0, 0);
  if (now.getTime() < at.getTime() || now.getTime() - at.getTime() > grace || at.getTime() < star.createdAt) return null;
  const slot = localSlot(at);
  return star.lastRun === slot ? null : slot;
}

const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fullDays = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
export function describeSchedule(schedule: StarSchedule | undefined, language = 'en-US') {
  if (!schedule) return '';
  const [hours, minutes] = schedule.time.split(':').map(Number);
  const time = new Date(2026, 0, 1, hours, minutes).toLocaleTimeString(language, {hour: 'numeric', minute: '2-digit'});
  const days = schedule.days.join(',');
  const when = days === '0,1,2,3,4,5,6' ? 'Every day' : days === '1,2,3,4,5' ? 'Weekdays' : days === '0,6' ? 'Weekends'
    : schedule.days.length === 1 ? fullDays[schedule.days[0]] : schedule.days.map(day => dayNames[day]).join(', ');
  return `${when} at ${time}`;
}

/** The card's small line under a Star's name. */
export function starMeta(star: Star, language = 'en-US') {
  const where = star.browser ? 'Browser · ' : '';
  if (star.kind === 'automation') return where + describeSchedule(star.schedule, language);
  if (star.kind === 'skill') { const first = star.trigger.split(',')[0]?.trim(); return where + (first ? `“${first}”` : 'By name'); }
  if (star.kind === 'rule') return 'Every request';
  return star.enabled ? 'On' : 'Off';
}

/* ---------- Changes (the API and the browser's local copy use the same rules) ---------- */

export type StarAction =
  | {action: 'save'; star: unknown}
  | {action: 'toggle'; id: string; enabled: boolean}
  | {action: 'remove'; id: string}
  | {action: 'add-library'; libraryId: string}
  | {action: 'claim'; id: string; slot: string};

export const editActions = ['save', 'toggle', 'remove', 'add-library'] as const;

/** Returns the new list (the same array when nothing changed) or an error the owner can read. */
export function applyStarAction(stars: Star[], body: Record<string, unknown>, now = Date.now()): {stars: Star[]; error?: string; claimed?: boolean; star?: Star} {
  const action = String(body.action || ''), id = String(body.id || '');
  if (action === 'save') {
    const incoming = body.star && typeof body.star === 'object' ? body.star as Partial<Star> : {};
    const old = stars.find(star => star.id === incoming.id);
    if (incoming.kind === 'tool' || old?.kind === 'tool') return {stars, error: 'Tools are built in. You can turn them on or off.'};
    const star = cleanStar({...old, ...incoming, id: old?.id ?? (typeof incoming.id === 'string' && incoming.id ? incoming.id : newStarId()),
      source: old?.source ?? (incoming.source === 'cove' ? 'cove' : 'custom'), libraryId: old?.libraryId, lastRun: old?.lastRun,
      createdAt: old?.createdAt ?? now, updatedAt: now}, now);
    if (!star) return {stars, error: incoming.kind === 'automation' ? 'Give the automation a name, what to do, a day and a time.' : 'Give the Star a name and what Cove should do.'};
    if (!old && stars.filter(item => item.kind !== 'tool').length >= STAR_LIMITS.stars) return {stars, error: `You can keep up to ${STAR_LIMITS.stars} Stars. Remove one first.`};
    return {stars: old ? stars.map(item => item.id === star.id ? star : item) : [...stars, star], star};
  }
  if (action === 'add-library') {
    const libraryId = String(body.libraryId || '');
    if (stars.some(star => star.libraryId === libraryId)) return {stars, error: 'That Star is already in your list.'};
    const star = fromLibrary(libraryId, now);
    if (!star) return {stars, error: 'Choose a Star from the library.'};
    if (stars.filter(item => item.kind !== 'tool').length >= STAR_LIMITS.stars) return {stars, error: `You can keep up to ${STAR_LIMITS.stars} Stars. Remove one first.`};
    return {stars: [...stars, star], star};
  }
  const target = stars.find(star => star.id === id);
  if (!target) return {stars, error: 'That Star is gone. Refresh and try again.'};
  if (action === 'toggle') return {stars: stars.map(star => star.id === id ? {...star, enabled: body.enabled === true, updatedAt: now} : star)};
  if (action === 'remove') return target.kind === 'tool' ? {stars, error: 'Tools are built in. Turn it off instead.'} : {stars: stars.filter(star => star.id !== id)};
  if (action === 'claim') {
    // Only the first device to claim a slot runs the automation.
    const slot = String(body.slot || '');
    if (target.kind !== 'automation' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(slot) || target.lastRun === slot || (target.lastRun && target.lastRun > slot)) return {stars, claimed: false};
    return {stars: stars.map(star => star.id === id ? {...star, lastRun: slot} : star), claimed: true};
  }
  return {stars, error: 'Choose a valid action.'};
}
