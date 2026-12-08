export type CalendarView = "day" | "week" | "month" | "agenda";

/** The weeks a month actually needs (4 to 6), so rows are as tall as they can be, like Google Calendar. */
export function monthGridDays(anchor: Date) {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const daysInMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
  const weeks = Math.ceil((first.getDay() + daysInMonth) / 7);
  return Array.from({length: weeks * 7}, (_, index) => new Date(first.getFullYear(), first.getMonth(), index - first.getDay() + 1));
}

/** The small month picker always shows six weeks so it never changes height. */
export function miniMonthDays(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  return Array.from({length: 42}, (_, index) => new Date(first.getFullYear(), first.getMonth(), index - first.getDay() + 1));
}

/** "December 2026", "Dec 6 – 12, 2026" or "Monday, December 7, 2026". */
export function calendarTitle(view: CalendarView, anchor: Date, days: Date[], language: string) {
  if (view === "day") return anchor.toLocaleDateString(language, {weekday: "long", month: "long", day: "numeric", year: "numeric"});
  if (view === "week" && days.length) {
    const format = new Intl.DateTimeFormat(language, {month: "short", day: "numeric", year: "numeric"});
    const start = days[0], end = days[days.length - 1];
    return typeof format.formatRange === "function" ? format.formatRange(start, end) : `${format.format(start)} – ${format.format(end)}`;
  }
  return anchor.toLocaleDateString(language, {month: "long", year: "numeric"});
}

export function isTypingTarget(target: EventTarget | null) {
  if (!target || typeof (target as Element).closest !== "function") return false;
  const element = target as HTMLElement;
  return Boolean(element.isContentEditable || element.closest("input,textarea,select,[contenteditable=''],[contenteditable=true],[role=dialog],[role=textbox]"));
}
