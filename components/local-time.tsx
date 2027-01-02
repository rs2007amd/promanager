"use client";

import { useSyncExternalStore } from "react";

export const formatMoment = (date: Date, dayOnly: boolean, timeZone?: string) =>
  date.toLocaleString("en-US", { timeZone, year: "numeric", month: "short", day: "numeric", ...(!dayOnly && { hour: "numeric", minute: "2-digit", timeZoneName: "short" }) });

const never = () => () => {};

// A moment in the time zone of whoever is looking. Only their browser knows
// it, so the page arrives with UTC and changes as soon as it has loaded. Not for
// dates without a time, such as a due date: those are the same day everywhere.
export function LocalTime({ date, dayOnly = false }: { date: Date; dayOnly?: boolean }) {
  const text = useSyncExternalStore(never, () => formatMoment(date, dayOnly), () => formatMoment(date, dayOnly, "UTC"));
  return <time dateTime={date.toISOString()}>{text}</time>;
}
