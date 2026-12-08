"use client";
import {useEffect, useRef, type CSSProperties} from "react";
import {calendarDayOverlap, compactTimeRange, entryEnd} from "../lib/calendar-presentation";
import {entryTooltip, type CalendarEntry} from "./CalendarMonth";
import styles from "./OfficeDesk.module.css";

const dateKey = (day: Date) => `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,"0")}-${String(day.getDate()).padStart(2,"0")}`;

/** Schedule list like Google's: one row per day that has events, today marked, times in a column, scrolled to today. */
export default function CalendarAgenda({days, entries, language, detail, onSelect, onOpenDay, empty}: {days: Date[]; entries: CalendarEntry[]; language: string; detail: (item: CalendarEntry) => string; onSelect: (id: string, from: Element | null) => void; onOpenDay: (day: Date) => void; empty: string}) {
  const list = useRef<HTMLDivElement>(null), today = dateKey(new Date());
  const groups = days.map(day => ({day, items: entries.filter(item => calendarDayOverlap(item, day))})).filter(group => group.items.length);
  const first = days[0] ? dateKey(days[0]) : "";
  useEffect(() => {
    const target = list.current?.querySelector<HTMLElement>("[data-upcoming]");
    if (list.current && target) list.current.scrollTop = target.offsetTop - list.current.offsetTop;
  }, [first]);
  if (!groups.length) return <div className={styles.agenda}><p>{empty}</p></div>;
  const upcoming = groups.find(group => dateKey(group.day) >= today);
  return <div ref={list} className={styles.agenda}>
    {groups.map(group => {
      const key = dateKey(group.day);
      return <section key={key} className={key === today ? styles.isToday : ""} {...(group === upcoming ? {"data-upcoming": ""} : {})}>
        <button type="button" className={styles.agendaDate} aria-label={`Show ${group.day.toDateString()}`} onClick={() => onOpenDay(group.day)}><b className={key === today ? styles.today : ""}>{group.day.getDate()}</b><span><span>{group.day.toLocaleDateString(language, {weekday: "short"})}</span><span>{group.day.toLocaleDateString(language, {month: "short"})}</span></span></button>
        <div>{group.items.map(item => {
          const allDay = Boolean(item.allDay || item.allDayDate);
          const sub = detail(item);
          return <button type="button" key={item.id} className={`${styles.agendaRow} ${styles[item.kind]} ${item.status === "done" ? styles.done : ""}`} style={item.color ? {"--chip": item.color} as CSSProperties : undefined} title={entryTooltip(item, language)} onClick={event => onSelect(item.id, event.currentTarget)}>
            <i aria-hidden="true"/><time>{allDay ? "All day" : compactTimeRange(item.dueAt, entryEnd(item), language)}</time><span><b>{item.title}</b>{sub && <small>{sub}</small>}</span>
          </button>;
        })}</div>
      </section>;
    })}
  </div>;
}
