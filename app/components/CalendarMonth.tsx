"use client";
import Icon from "./Icon";
import {useEffect, useRef, useState, type CSSProperties} from "react";
import {compactTime, weekLayout, type TimedEntry, type WeekPiece} from "../lib/calendar-presentation";
import styles from "./OfficeDesk.module.css";

export type CalendarEntry = TimedEntry & {title: string; kind: string; status: string; color?: string; cal?: {calendarName: string}};
type Select = (id: string, from: Element | null) => void;

const dateKey = (day: Date) => `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,"0")}-${String(day.getDate()).padStart(2,"0")}`;
// Sizes the month grid is measured against: date row, one event line, the gap between lines and the cell's bottom padding.
const HEADER = 28, LINE = 21, GAP = 2, PAD = 3;

export function entryTooltip(item: CalendarEntry, language: string) {
  return `${item.title} · ${item.allDay || item.allDayDate ? "All day" : compactTime(item.dueAt, language)}${item.cal ? " · " + item.cal.calendarName : ""}`;
}

/** One event line, Google/Apple style: timed events are a colored dot, the time and the title; all-day and multi-day events are filled bars. */
export function EventLine({item, language, onSelect, bar, piece, style}: {item: CalendarEntry; language: string; onSelect: Select; bar?: boolean; piece?: Pick<WeekPiece<CalendarEntry>, "continuesBefore" | "continuesAfter">; style?: CSSProperties}) {
  const allDay = Boolean(item.allDay || item.allDayDate);
  const classes = [styles.line, styles[item.kind], bar ? styles.bar : styles.dotLine, item.status === "done" ? styles.done : "", piece?.continuesBefore ? styles.fromBefore : "", piece?.continuesAfter ? styles.toAfter : ""].filter(Boolean).join(" ");
  return <button type="button" className={classes} style={{...(item.color ? {"--chip": item.color} as CSSProperties : {}), ...style}} title={entryTooltip(item, language)} onClick={event => {event.stopPropagation(); onSelect(item.id, event.currentTarget);}}>
    {!bar && <i aria-hidden="true"/>}
    {!allDay && (!bar || !piece?.continuesBefore) && <time>{compactTime(item.dueAt, language)}</time>}
    <span>{item.title}</span>
  </button>;
}

export default function CalendarMonth({days, month, entries, language, onCreate, onSelect, onOpenDay, moreLabel}: {days: Date[]; month: number; entries: CalendarEntry[]; language: string; onCreate: (day: Date) => void; onSelect: Select; onOpenDay: (day: Date) => void; moreLabel: (count: number) => string}) {
  const root = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null), popover = useRef<HTMLDivElement>(null);
  const weeks = Array.from({length: days.length / 7}, (_, index) => days.slice(index * 7, index * 7 + 7));
  const [size, setSize] = useState({height: 0, capacity: 4});
  const [more, setMore] = useState<{day: Date; left: number; top: number; width: number} | null>(null);
  const today = dateKey(new Date());

  // Every week row gets the same height and the grid fills the window; the number of event lines that fit is measured,
  // never guessed, so a busy day shows "+N more" instead of running into the next week.
  useEffect(() => {
    const element = grid.current;
    if (!element) return;
    const measure = () => {
      const top = element.getBoundingClientRect().top + (document.scrollingElement?.scrollTop || 0);
      const height = Math.max(weeks.length * 104, Math.round(window.innerHeight - top - 28));
      const row = (element.clientHeight || height) / weeks.length;
      const capacity = element.clientHeight ? Math.max(1, Math.floor((row - HEADER - PAD) / (LINE + GAP))) : 4;
      setSize(previous => previous.height === height && previous.capacity === capacity ? previous : {height, capacity});
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    window.addEventListener("resize", measure);
    return () => {observer?.disconnect(); window.removeEventListener("resize", measure);};
  }, [weeks.length]);

  useEffect(() => {
    if (!more) return;
    const key = (event: KeyboardEvent) => {if (event.key === "Escape") {event.stopPropagation(); setMore(null);}};
    const down = (event: PointerEvent) => {const target = event.target instanceof Node ? event.target : null; if (target && popover.current && !popover.current.contains(target) && !(target instanceof Element && target.closest('[aria-label="Event details"]'))) setMore(null);};
    window.addEventListener("keydown", key, true); window.addEventListener("pointerdown", down);
    popover.current?.focus({preventScroll: true});
    return () => {window.removeEventListener("keydown", key, true); window.removeEventListener("pointerdown", down);};
  }, [more]);

  // The popover sits over the day it lists, inside the board (the board's glass blur makes "fixed" behave like "absolute").
  function openMore(day: Date, from: HTMLElement) {
    const box = root.current?.getBoundingClientRect();
    const cell = from.closest("[data-week]")?.querySelectorAll("[data-cell]")[day.getDay()] as HTMLElement | undefined;
    if (!box) return;
    const rect = (cell || from).getBoundingClientRect(), width = Math.min(box.width - 16, Math.max(rect.width + 24, 240));
    const left = Math.min(Math.max(8, rect.left - box.left - 12), box.width - width - 8);
    const top = Math.max(8, Math.min(rect.top - box.top - 8, box.height - 380));
    setMore({day, left, top, width});
  }

  const moreDay = more ? weekLayout([more.day], entries, 999).pieces : [];
  return <div ref={root} className={styles.month}>
    <div className={styles.weekdays}>{days.slice(0, 7).map(day => <b key={day.getDay()}>{day.toLocaleDateString(language, {weekday: "short"})}</b>)}</div>
    <div ref={grid} className={styles.monthGrid} style={{gridTemplateRows: `repeat(${weeks.length},minmax(0,1fr))`, ...(size.height ? {height: size.height} : {})}}>
      {weeks.map(week => {
        const layout = weekLayout(week, entries, size.capacity);
        return <div className={styles.monthWeek} key={dateKey(week[0])} data-week="" style={{gridTemplateRows: `${HEADER}px repeat(${size.capacity},${LINE}px) minmax(0,1fr)`}}>
          {week.map((day, index) => <button type="button" key={dateKey(day)} data-cell="" className={`${styles.cell} ${day.getMonth() !== month ? styles.outside : ""}`} style={{gridColumn: index + 1, gridRow: "1 / -1"}} aria-label={`Create event on ${day.toDateString()}`} onClick={() => onCreate(day)}/>)}
          {week.map((day, index) => <button type="button" key={"d" + dateKey(day)} className={`${styles.dayNumber} ${dateKey(day) === today ? styles.today : ""} ${day.getMonth() !== month ? styles.outside : ""}`} style={{gridColumn: index + 1, gridRow: 1}} aria-label={`Show ${day.toDateString()}`} onClick={() => onOpenDay(day)}>{day.getDate() === 1 ? day.toLocaleDateString(language, {month: "short", day: "numeric"}) : day.getDate()}</button>)}
          {layout.pieces.map(piece => <EventLine key={piece.item.id + ":" + piece.start} item={piece.item} language={language} onSelect={onSelect} bar={piece.spanning} piece={piece} style={{gridColumn: `${piece.start + 1} / span ${piece.span}`, gridRow: piece.lane + 2}}/>)}
          {week.map((day, index) => layout.hidden[index] > 0 && <button type="button" key={"m" + dateKey(day)} className={styles.more} style={{gridColumn: index + 1, gridRow: layout.limit[index] + 2}} aria-haspopup="dialog" onClick={event => openMore(day, event.currentTarget)}>{moreLabel(layout.hidden[index])}</button>)}
        </div>;
      })}
    </div>
    {more && <div ref={popover} tabIndex={-1} role="dialog" aria-label={`Events on ${more.day.toDateString()}`} className={styles.morePopover} style={{left: more.left, top: more.top, width: more.width}}>
      <header><span>{more.day.toLocaleDateString(language, {weekday: "short"})}</span><button type="button" className={dateKey(more.day) === today ? styles.today : ""} aria-label={`Show ${more.day.toDateString()}`} onClick={() => {setMore(null); onOpenDay(more.day);}}>{more.day.getDate()}</button><button type="button" className={styles.moreClose} aria-label="Close" onClick={() => setMore(null)}><Icon name="close" size={18}/></button></header>
      <div>{moreDay.map(piece => <EventLine key={piece.item.id} item={piece.item} language={language} onSelect={onSelect} bar={piece.spanning}/>)}</div>
    </div>}
  </div>;
}
