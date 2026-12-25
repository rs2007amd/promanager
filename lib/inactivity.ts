import type { Role } from "./roles";

// Rules for turning off accounts nobody uses. Dates only, no database, so
// the rules can be tested on their own.

const DAY_MS = 86_400_000;

export const WARNING_DAYS = 14;

// Admins are never disabled automatically: they are the ones who can undo it
export const INACTIVE_DAYS: Record<Exclude<Role, "ADMIN">, number> = { MANAGER: 90, TENANT: 180 };

// Activity has only been recorded since this day, so nobody counts as unused
// from any earlier
const TRACKED_SINCE = new Date("2026-12-25T00:00:00Z");

export type Usage = {
  role: Role;
  createdAt: Date;
  lastActiveAt: Date | null;
  lastEnabledAt: Date | null; // an admin turned it back on
  warnedAt: Date | null;
};

export function unusedSince(u: Usage): Date {
  const times = [TRACKED_SINCE, u.createdAt, u.lastActiveAt, u.lastEnabledAt].map((d) => d?.getTime() ?? 0);
  return new Date(Math.max(...times));
}

// When the account will be disabled, or null if no warning is in effect.
// A warning from before the last use doesn't count.
export function disableDate(u: Usage): Date | null {
  if (u.role === "ADMIN" || !u.warnedAt) return null;
  const since = unusedSince(u);
  if (u.warnedAt <= since) return null;
  const limit = since.getTime() + INACTIVE_DAYS[u.role] * DAY_MS;
  return new Date(Math.max(limit, u.warnedAt.getTime() + WARNING_DAYS * DAY_MS));
}

export function inactivityStep(u: Usage, now: Date): "none" | "warn" | "disable" {
  if (u.role === "ADMIN") return "none";
  const disableAt = disableDate(u);
  if (disableAt) return now >= disableAt ? "disable" : "none";
  const warnAt = unusedSince(u).getTime() + (INACTIVE_DAYS[u.role] - WARNING_DAYS) * DAY_MS;
  return now.getTime() >= warnAt ? "warn" : "none";
}
