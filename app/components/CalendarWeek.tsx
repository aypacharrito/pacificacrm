"use client";
import {useEffect, useRef, useState, type CSSProperties} from "react";
import {compactTime, compactTimeRange, entryEnd, timedEventPositions, weekLayout} from "../lib/calendar-presentation";
import {EventLine, entryTooltip, type CalendarEntry} from "./CalendarMonth";
import styles from "./OfficeDesk.module.css";

const HOUR = 56;
const dateKey = (day: Date) => `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,"0")}-${String(day.getDate()).padStart(2,"0")}`;

export default function CalendarWeek({days, entries, language, onCreate, onSelect, onOpenDay}: {days: Date[]; entries: CalendarEntry[]; language: string; onCreate: (day: Date, hour?: number, minute?: number) => void; onSelect: (id: string, from: Element | null) => void; onOpenDay?: (day: Date) => void}) {
  const viewport = useRef<HTMLDivElement>(null), today = dateKey(new Date());
  const [now, setNow] = useState(() => new Date());
  const first = dateKey(days[0]), showsToday = days.some(day => dateKey(day) === today);
  // Keep the red "now" line moving.
  useEffect(() => {const timer = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(timer);}, []);
  // Open where the day is: an hour before now when today is shown, otherwise at the start of the working day.
  useEffect(() => {
    const current = new Date();
    if (viewport.current) viewport.current.scrollTop = Math.max(0, showsToday ? (current.getHours() + current.getMinutes() / 60 - 2) * HOUR : 7.5 * HOUR);
  }, [first, showsToday, days.length]);
  const columns: CSSProperties = {gridTemplateColumns: `56px repeat(${days.length},minmax(0,1fr))`, ...(days.length === 1 ? {minWidth: 0} : {})};
  const allDay = weekLayout(days, entries.filter(item => item.allDay || item.allDayDate || Date.parse(entryEnd(item)) - Date.parse(item.dueAt) >= 864e5), 99);
  const nowTop = (now.getHours() * 60 + now.getMinutes()) * HOUR / 60;
  return <div ref={viewport} className={`${styles.weekViewport} ${days.length === 1 ? styles.dayViewport : ""}`} aria-label={days.length === 1 ? "Day schedule" : "Week schedule"}>
    <div className={styles.weekHeader} style={columns}><div className={styles.zone}>{new Intl.DateTimeFormat(language, {timeZoneName: "short"}).formatToParts(now).find(part => part.type === "timeZoneName")?.value}</div>{days.map(day => <div key={dateKey(day)} className={dateKey(day) === today ? styles.isToday : ""}><span>{day.toLocaleDateString(language, {weekday: days.length === 1 ? "long" : "short"})}</span><button type="button" className={dateKey(day) === today ? styles.today : ""} aria-label={`Show ${day.toDateString()}`} onClick={() => onOpenDay ? onOpenDay(day) : onCreate(day)}>{day.getDate()}</button></div>)}</div>
    <div className={styles.allDayRow} style={{...columns, gridTemplateRows: `repeat(${Math.max(1, allDay.lanes)},24px)`}}>
      <span style={{gridRow: "1 / -1"}}>All day</span>
      {days.map((day, index) => <button type="button" key={dateKey(day)} className={styles.allDayCell} style={{gridColumn: index + 2, gridRow: "1 / -1"}} aria-label={`Create event on ${day.toDateString()}`} onClick={() => onCreate(day)}/>)}
      {allDay.pieces.map(piece => <EventLine key={piece.item.id + ":" + piece.start} item={piece.item} language={language} onSelect={onSelect} bar piece={piece} style={{gridColumn: `${piece.start + 2} / span ${piece.span}`, gridRow: piece.lane + 1}}/>)}
    </div>
    <div className={styles.weekBody} style={columns}>
      <div className={styles.hourLabels}>{Array.from({length: 23}, (_, index) => <span key={index} style={{top: (index + 1) * HOUR}}>{compactTime(new Date(2026, 0, 1, index + 1), language)}</span>)}</div>
      {days.map(day => <div className={`${styles.weekColumn} ${dateKey(day) === today ? styles.isToday : ""}`} key={dateKey(day)}>
        {Array.from({length: 24}, (_, hour) => <button type="button" className={styles.hourSlot} key={hour} aria-label={`Add event ${day.toDateString()} ${hour}:00`} onClick={event => {const rect = event.currentTarget.getBoundingClientRect(); onCreate(day, hour, rect.height && event.clientY - rect.top >= rect.height / 2 ? 30 : 0);}}/>)}
        {timedEventPositions(entries.filter(item => !allDay.pieces.some(piece => piece.item.id === item.id)), day).map(({item, top, height, left, width}) => {
          const short = height < 40;
          return <button type="button" key={item.id} className={`${styles.timedEvent} ${styles[item.kind]} ${item.status === "done" ? styles.done : ""} ${short ? styles.short : ""}`} style={{top, height, left, width, ...(item.color ? {"--chip": item.color} as CSSProperties : {})}} onClick={event => onSelect(item.id, event.currentTarget)} title={entryTooltip(item, language)}>
            <span className={styles.eventTitle}>{item.title}{short && <time>, {compactTime(item.dueAt, language)}</time>}</span>
            {!short && <time className={styles.eventTime}>{compactTimeRange(item.dueAt, entryEnd(item), language)}</time>}
            {!short && height >= 60 && item.cal && <small className={styles.eventSource}>{item.cal.calendarName}</small>}
          </button>;
        })}
        {dateKey(day) === today && <div className={styles.nowLine} style={{top: nowTop}}/>}
      </div>)}
    </div>
  </div>;
}
