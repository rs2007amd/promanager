// Due dates are days without a time, kept as midnight UTC. Whether such a day
// has passed depends on where the property is.

const EASTERN = "America/New_York";
const CENTRAL = "America/Chicago";
const MOUNTAIN = "America/Denver";
const PACIFIC = "America/Los_Angeles";

const zones: Record<string, string[]> = {
  [CENTRAL]: ["AL", "AR", "IA", "IL", "KS", "LA", "MN", "MO", "MS", "ND", "NE", "OK", "SD", "TN", "TX", "WI"],
  [MOUNTAIN]: ["CO", "ID", "MT", "NM", "UT", "WY"],
  [PACIFIC]: ["CA", "NV", "OR", "WA"],
  "America/Phoenix": ["AZ"],
  "America/Anchorage": ["AK"],
  "Pacific/Honolulu": ["HI"],
  "America/Puerto_Rico": ["PR", "VI"],
  "Pacific/Guam": ["GU", "MP"],
  "Pacific/Pago_Pago": ["AS"],
};

// The parts of a state in another zone than the rest, by the first three
// digits of the ZIP code. Close to a border this can be an hour off.
const exceptions: Record<string, Record<string, string[]>> = {
  FL: { [CENTRAL]: ["324", "325"] },
  ID: { [PACIFIC]: ["835", "838"] },
  IN: { [CENTRAL]: ["463", "464", "476", "477"] },
  KY: { [CENTRAL]: ["420", "421", "422", "423", "424"] },
  ND: { [MOUNTAIN]: ["586"] },
  NE: { [MOUNTAIN]: ["693"] },
  OR: { [MOUNTAIN]: ["979"] },
  SD: { [MOUNTAIN]: ["577"] },
  TN: { [EASTERN]: ["373", "374", "376", "377", "378", "379"] },
  TX: { [MOUNTAIN]: ["798", "799", "885"] },
};

export type Place = { state: string; zip: string };

const find = (lists: Record<string, string[]>, value: string) => Object.keys(lists).find((zone) => lists[zone].includes(value));

export function timeZoneOf({ state, zip }: Place): string {
  const code = state.toUpperCase();
  return find(exceptions[code] ?? {}, zip.slice(0, 3)) ?? find(zones, code) ?? EASTERN;
}

// Today's date at the property, as midnight UTC like due dates
export function todayAt(place: Place, now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timeZoneOf(place), year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return new Date(Date.UTC(part("year"), part("month") - 1, part("day")));
}

// The moment a day, given as midnight UTC, begins at the property
export function startOfDayAt(day: Date, place: Place): Date {
  const timeZone = timeZoneOf(place);
  const offset = (at: Date) => Date.parse(`${at.toLocaleString("sv-SE", { timeZone }).replace(" ", "T")}Z`) - at.getTime();
  // Twice, because the clock may have changed in between
  const guess = new Date(day.getTime() - offset(day));
  return new Date(day.getTime() - offset(guess));
}

// "January 8, 2027", for emails about a moment. Pages use LocalTime, but an
// email can't know where it is read.
export const dayAt = (moment: Date, place: Place) => moment.toLocaleDateString("en-US", { timeZone: timeZoneOf(place), dateStyle: "long" });

// From the day after the due date. On the due date itself a charge is just due.
export function isOverdue(dueDate: Date, place: Place, now = new Date()): boolean {
  return dueDate < todayAt(place, now);
}
