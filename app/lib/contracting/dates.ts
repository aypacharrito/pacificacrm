import type { ISODate, ISOTime } from "./types";

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function isDate(value: unknown): value is ISODate {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function isTime(value: unknown): value is ISOTime {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));
}

/** Inclusive start, exclusive end. Missing start means "not established", so the date is outside. */
export function within(date: ISODate, from?: ISODate, to?: ISODate) {
  if (!from) return false;
  return from <= date && (!to || date < to);
}

/** A license or coverage that expires on a date is still in force on that date. */
export function notExpired(date: ISODate, expiration?: ISODate) {
  return !expiration || date <= expiration;
}

export function daysBetween(from: ISODate, to: ISODate) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function addDays(date: ISODate, days: number): ISODate {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export const today = (now = new Date()): ISODate => now.toISOString().slice(0, 10);

export function overlaps(aFrom: ISODate, aTo: ISODate | undefined, bFrom: ISODate, bTo: ISODate | undefined) {
  return aFrom < (bTo ?? "9999-12-31") && bFrom < (aTo ?? "9999-12-31");
}
