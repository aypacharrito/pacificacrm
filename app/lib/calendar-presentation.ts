export type TimedEntry = {id: string; dueAt: string; durationMinutes?: number; allDay?: boolean; allDayDate?: string; allDayEnd?: string; endAt?: string};
export function calendarDayOverlap(entry: TimedEntry, day: Date) {
  const key = (value: Date) => [value.getFullYear(), String(value.getMonth()+1).padStart(2,"0"), String(value.getDate()).padStart(2,"0")].join("-");
  if(entry.allDay || entry.allDayDate) {
    const start = entry.allDayDate || key(new Date(entry.dueAt));
    const date = key(day);
    return entry.allDayEnd ? date >= start && date < entry.allDayEnd : date === start;
  }
  const first = new Date(day.getFullYear(),day.getMonth(),day.getDate()).getTime();
  const next = new Date(day.getFullYear(),day.getMonth(),day.getDate()+1).getTime();
  const start = Date.parse(entry.dueAt);
  return start < next && (entry.endAt ? Date.parse(entry.endAt) > first : start >= first);
}
export function timedEventPositions<T extends TimedEntry>(entries: T[], day: Date) {
  const first = new Date(day.getFullYear(),day.getMonth(),day.getDate()).getTime();
  const next = new Date(day.getFullYear(),day.getMonth(),day.getDate()+1).getTime();
  const rows = entries.filter(item => !item.allDay && !item.allDayDate && calendarDayOverlap(item,day)).map(item => {
    const date = new Date(item.dueAt);
    const start = date.getTime() < first ? 0 : date.getHours() * 60 + date.getMinutes();
    const duration = Number.isFinite(item.durationMinutes) ? Math.max(15, item.durationMinutes!) : 30;
    const endDate = item.endAt ? new Date(item.endAt) : null;
    const end = endDate ? endDate.getTime() >= next ? 1440 : Math.max(start+15,endDate.getHours()*60+endDate.getMinutes()) : start+duration;
    return {item, start, end: Math.min(1440,end), collisionEnd: Math.min(1440,Math.max(start+27,end)), column: 0};
  }).sort((a,b) => a.start-b.start || a.end-b.end || a.item.id.localeCompare(b.item.id));
  const result: {item: T; top: number; height: number; left: string; width: string}[] = [];
  let group: typeof rows = [], end = -1;
  const flush = () => {
    const columns: number[] = [];
    for (const row of group) {
      let column = columns.findIndex(until => until <= row.start);
      if (column < 0) column = columns.length;
      columns[column] = row.collisionEnd; row.column = column;
    }
    for (const row of group) result.push({item: row.item, top: row.start * 56 / 60, height: Math.max(20, (row.end-row.start)*56/60-3), left: `calc(${row.column * 100 / columns.length}% + 2px)`, width: `calc(${100 / columns.length}% - 4px)`});
    group = [];
  };
  for (const row of rows) {if (row.start >= end && group.length) flush(); group.push(row); end = Math.max(end, row.collisionEnd);}
  if (group.length) flush();
  return result;
}

/** "8:30am", "10am", "1:30pm" in 12-hour locales; "13:30" where the locale uses 24 hours (as Google Calendar does). */
export function compactTime(value: string | Date, language = "en-US") {
  const parts = new Intl.DateTimeFormat(language, {hour: "numeric", minute: "2-digit"}).formatToParts(new Date(value));
  const period = parts.find(part => part.type === "dayPeriod");
  if (!period) return parts.map(part => part.value).join("");
  const hour = parts.find(part => part.type === "hour")?.value || "";
  const minute = parts.find(part => part.type === "minute")?.value || "00";
  return `${hour}${minute === "00" ? "" : ":" + minute}${period.value.toLowerCase().replace(/[\s.]/g, "")}`;
}

/** "10 – 10:30am", "11:30am – 1pm": one shared am/pm when both ends have the same one. */
export function compactTimeRange(start: string | Date, end: string | Date, language = "en-US") {
  const a = compactTime(start, language), b = compactTime(end, language);
  const period = (text: string) => text.match(/[a-z]+$/)?.[0] || "";
  return period(a) && period(a) === period(b) ? `${a.slice(0, -period(a).length)} – ${b}` : `${a} – ${b}`;
}

export function entryEnd(entry: TimedEntry) {
  if (entry.endAt) return entry.endAt;
  const minutes = Number.isFinite(entry.durationMinutes) ? entry.durationMinutes! : 30;
  return new Date(Date.parse(entry.dueAt) + minutes * 60000).toISOString();
}

export type WeekPiece<T> = {item: T; start: number; span: number; lane: number; spanning: boolean; continuesBefore: boolean; continuesAfter: boolean};
export type WeekLayout<T> = {pieces: WeekPiece<T>[]; hidden: number[]; limit: number[]; lanes: number; days: T[][]};

/**
 * Lays one week row out the way Google, Outlook and Apple Calendar do: all-day and multi-day events are bars that keep
 * the same lane across the days they cover, single-day events fill the free lanes below, and a day with more events
 * than `capacity` lanes shows `capacity - 1` of them plus a "+N more" line, so nothing ever spills into the next week.
 */
export function weekLayout<T extends TimedEntry>(week: Date[], entries: T[], capacity: number): WeekLayout<T> {
  const before = new Date(week[0].getFullYear(), week[0].getMonth(), week[0].getDate() - 1);
  const after = new Date(week[week.length - 1].getFullYear(), week[week.length - 1].getMonth(), week[week.length - 1].getDate() + 1);
  const rows = entries.map(item => {
    const covered = week.map((day, index) => calendarDayOverlap(item, day) ? index : -1).filter(index => index >= 0);
    if (!covered.length) return null;
    const start = covered[0], end = covered[covered.length - 1];
    const continuesBefore = start === 0 && calendarDayOverlap(item, before), continuesAfter = end === week.length - 1 && calendarDayOverlap(item, after);
    const spanning = Boolean(item.allDay || item.allDayDate) || end > start || continuesBefore || continuesAfter;
    return {item, start, span: end - start + 1, lane: 0, spanning, continuesBefore, continuesAfter};
  }).filter((row): row is WeekPiece<T> => Boolean(row));
  rows.sort((a, b) => Number(b.spanning) - Number(a.spanning) || a.start - b.start || b.span - a.span || Date.parse(a.item.dueAt) - Date.parse(b.item.dueAt) || a.item.id.localeCompare(b.item.id));
  const used = week.map(() => new Set<number>());
  for (const row of rows) {
    let lane = 0;
    while (Array.from({length: row.span}, (_, offset) => used[row.start + offset].has(lane)).some(Boolean)) lane++;
    row.lane = lane;
    for (let offset = 0; offset < row.span; offset++) used[row.start + offset].add(lane);
  }
  const total = used.map(lanes => lanes.size);
  const limit = total.map(count => count > capacity ? Math.max(0, capacity - 1) : capacity);
  const pieces: WeekPiece<T>[] = [], shown = week.map(() => 0);
  for (const row of rows) {
    let run = -1;
    const close = (end: number) => {
      if (run < 0) return;
      pieces.push({...row, start: run, span: end - run, continuesBefore: run > row.start || row.continuesBefore, continuesAfter: end < row.start + row.span || row.continuesAfter});
      run = -1;
    };
    for (let day = row.start; day < row.start + row.span; day++) {
      if (row.lane < limit[day]) {if (run < 0) run = day; shown[day]++;}
      else close(day);
    }
    close(row.start + row.span);
  }
  const days = week.map((_, index) => rows.filter(row => index >= row.start && index < row.start + row.span).sort((a, b) => a.lane - b.lane).map(row => row.item));
  return {pieces, hidden: total.map((count, index) => count - shown[index]), limit, lanes: Math.max(0, ...rows.map(row => row.lane + 1)), days};
}
