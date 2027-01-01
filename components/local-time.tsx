"use client";

import { useSyncExternalStore } from "react";

const format = (date: Date, timeZone?: string) =>
  date.toLocaleString("en-US", { timeZone, year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });

const never = () => () => {};

// A moment in the time zone of whoever is looking. Only their browser knows
// it, so the page arrives with UTC and changes as soon as it has loaded.
export function LocalTime({ date }: { date: Date }) {
  const text = useSyncExternalStore(never, () => format(date), () => format(date, "UTC"));
  return <time dateTime={date.toISOString()}>{text}</time>;
}
