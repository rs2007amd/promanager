import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { reminderKindFor } from "./reminders";
import { dayAt, isOverdue, startOfDayAt, timeZoneOf, todayAt } from "./time-zone";

const newYork = { state: "NY", zip: "10001" };
const losAngeles = { state: "CA", zip: "90001" };
const due = new Date("2026-12-31T00:00:00Z");

describe("timeZoneOf", () => {
  it("goes by state, and by ZIP code where a state has two zones", () => {
    expect(timeZoneOf(newYork)).toBe("America/New_York");
    expect(timeZoneOf({ state: "al", zip: "36104" })).toBe("America/Chicago");
    expect(timeZoneOf({ state: "FL", zip: "33101" })).toBe("America/New_York");
    expect(timeZoneOf({ state: "FL", zip: "32501-1234" })).toBe("America/Chicago");
    expect(timeZoneOf({ state: "TX", zip: "79901" })).toBe("America/Denver");
    expect(timeZoneOf({ state: "XX", zip: "00000" })).toBe("America/New_York");
  });
});

it("finds when a day begins at a place, also when the clock changes", () => {
  const start = (day: string, place = newYork) => startOfDayAt(new Date(`${day}T00:00:00Z`), place).toISOString();
  expect(start("2027-01-10")).toBe("2027-01-10T05:00:00.000Z");
  expect(start("2027-01-10", losAngeles)).toBe("2027-01-10T08:00:00.000Z");
  // Daylight saving time: March 14 to November 7, 2027
  expect(["2027-03-14", "2027-03-15", "2027-11-07", "2027-11-08"].map((d) => start(d))).toEqual(["2027-03-14T05:00:00.000Z", "2027-03-15T04:00:00.000Z", "2027-11-07T04:00:00.000Z", "2027-11-08T05:00:00.000Z"]);
  expect(start("2027-01-10", { state: "GU", zip: "96910" })).toBe("2027-01-09T14:00:00.000Z");
});

it("names the day of a moment at a place", () => {
  const moment = new Date("2027-01-09T06:00:00Z");
  expect(dayAt(moment, newYork)).toBe("January 9, 2027");
  expect(dayAt(moment, losAngeles)).toBe("January 8, 2027");
});

describe("isOverdue", () => {
  it("is not overdue on the evening of the due date, when it is already tomorrow in UTC", () => {
    const evening = new Date("2027-01-01T02:54:00Z"); // 9:54 PM Eastern on Dec 31
    expect(todayAt(newYork, evening)).toEqual(due);
    expect(isOverdue(due, newYork, evening)).toBe(false);
    expect(reminderKindFor(due, todayAt(newYork, evening))).toBe("ON_DUE");
  });

  it("is not overdue during the due date", () => {
    expect(isOverdue(due, newYork, new Date("2026-12-31T15:00:00Z"))).toBe(false);
  });

  it("becomes overdue at midnight where the property is", () => {
    const midnight = new Date("2027-01-01T05:00:00Z");
    expect(isOverdue(due, newYork, new Date(midnight.getTime() - 1))).toBe(false);
    expect(isOverdue(due, newYork, midnight)).toBe(true);
    expect(isOverdue(due, losAngeles, midnight)).toBe(false);
  });

  it("follows daylight saving time", () => {
    const july = new Date("2026-07-01T00:00:00Z");
    expect(isOverdue(july, newYork, new Date("2026-07-02T03:59:00Z"))).toBe(false);
    expect(isOverdue(july, newYork, new Date("2026-07-02T04:00:00Z"))).toBe(true);
  });
});

it("runs the scheduled jobs when the new day has begun in every US state", () => {
  // The latest is Hawaii
  const hawaii = { state: "HI", zip: "96813" };
  expect(todayAt(hawaii, new Date("2027-01-01T09:59:00Z"))).toEqual(new Date("2026-12-31T00:00:00Z"));
  const { crons }: { crons: { schedule: string }[] } = JSON.parse(readFileSync("vercel.json", "utf8"));
  for (const { schedule } of crons) {
    const [minute, hour] = schedule.split(" ").map(Number);
    expect(todayAt(hawaii, new Date(Date.UTC(2027, 0, 1, hour, minute)))).toEqual(new Date("2027-01-01T00:00:00Z"));
  }
});
