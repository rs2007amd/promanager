import type { RequestStatus } from "./generated/prisma/enums";

// Visits, statuses and insurance dates, without a database. Safe to use in the
// browser. A visit is at the property's local time, exactly as it was typed, so
// nothing here converts time zones.

export type Visit = { date: Date; start: number; end: number };
export type JobStatus = "OPEN" | "ASSIGNED" | "SCHEDULED" | "COMPLETED";

type VisitFields = { visitDate: Date | null; visitStart: number | null; visitEnd: number | null };

export function visitOf(job: VisitFields | null | undefined): Visit | null {
  if (!job?.visitDate || job.visitStart === null || job.visitEnd === null) return null;
  return { date: job.visitDate, start: job.visitStart, end: job.visitEnd };
}

export function jobStatus(status: RequestStatus, job: VisitFields | null | undefined): JobStatus {
  if (status === "RESOLVED") return "COMPLETED";
  if (status === "OPEN") return "OPEN";
  return visitOf(job) ? "SCHEDULED" : "ASSIGNED";
}

export const sameVisit = (a: Visit | null, b: Visit | null) =>
  a === b || (!!a && !!b && a.date.getTime() === b.date.getTime() && a.start === b.start && a.end === b.end);

// "09:30" as in a time input
export const toTimeInput = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
export const toDateInput = (date: Date) => date.toISOString().slice(0, 10);

function clock(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

export function formatVisit({ date, start, end }: Visit): string {
  const day = date.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });
  return `${day}, ${clock(start)} to ${clock(end)}`;
}

const DAY_MS = 86_400_000;
export const DAYS_AFTER_VISIT = 14;
export const DAYS_WITHOUT_VISIT = 30;

// The day of the visit counts in full, wherever the property is
export function linkExpiry(visit: Visit | null, now = new Date()): Date {
  return new Date(visit ? visit.date.getTime() + (DAYS_AFTER_VISIT + 2) * DAY_MS : now.getTime() + DAYS_WITHOUT_VISIT * DAY_MS);
}

// Two days, because the day may not be over yet at the property
export const visitPassed = (visit: Visit, now = new Date()) => now.getTime() - visit.date.getTime() >= 2 * DAY_MS;

type VisitInput = { visit: Visit | null; error?: undefined } | { error: { field: "date" | "start"; text: string } };

// All three or none. Yesterday is accepted, because it can still be yesterday
// at the property.
export function readVisit(date: string, start: string, end: string, now = new Date()): VisitInput {
  if (!date && !start && !end) return { visit: null };
  const wrong = (field: "date" | "start", text: string): VisitInput => ({ error: { field, text } });
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  if (!day || Number.isNaN(day.getTime()) || toDateInput(day) !== date) return wrong("date", "Choose a date");
  const age = now.getTime() - day.getTime();
  if (age >= 2 * DAY_MS) return wrong("date", "This date has passed");
  if (age < -366 * DAY_MS) return wrong("date", "Choose a date within a year");
  const [from, to] = [start, end].map((t) => {
    const parts = t.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
    return parts ? Number(parts[1]) * 60 + Number(parts[2]) : null;
  });
  if (from === null || to === null) return wrong("start", "Choose a start and end time");
  if (to <= from) return wrong("start", "The end has to be after the start");
  return { visit: { date: day, start: from, end: to } };
}

// Dates as "2027-01-31", which compare as text. Valid through the last day.
export function insuranceWarning(expires: string | null, today: string, visitDate?: string): string | null {
  if (!expires) return null;
  if (expires < today) return "Insurance expired";
  return visitDate && expires < visitDate ? "Insurance expires before the visit" : null;
}
