import { describe, expect, it } from "vitest";
import { disableDate, inactivityStep, type Usage } from "./inactivity";
import { buildInactivityEmail } from "./inactivity-email";

const start = new Date("2027-06-01T07:00:00Z");
const day = (n: number) => new Date(start.getTime() + n * 86_400_000);
const usage = (u: Partial<Usage> = {}): Usage => ({
  role: "MANAGER", createdAt: new Date("2026-01-01"), lastActiveAt: start, lastEnabledAt: null, warnedAt: null, ...u,
});

describe("inactivityStep", () => {
  it("warns 14 days before the limit, then disables on it", () => {
    for (const [role, limit] of [["MANAGER", 90], ["TENANT", 180]] as const) {
      expect(inactivityStep(usage({ role }), day(limit - 15))).toBe("none");
      expect(inactivityStep(usage({ role }), day(limit - 14))).toBe("warn");
      const warned = usage({ role, warnedAt: day(limit - 14) });
      expect(inactivityStep(warned, day(limit - 1))).toBe("none");
      expect(inactivityStep(warned, day(limit))).toBe("disable");
    }
  });

  it("never disables without a warning, and always leaves 14 days after a late one", () => {
    expect(inactivityStep(usage(), day(1000))).toBe("warn");
    const late = usage({ warnedAt: day(1000) });
    expect(inactivityStep(late, day(1013))).toBe("none");
    expect(inactivityStep(late, day(1014))).toBe("disable");
    expect(disableDate(late)).toEqual(day(1014));
  });

  it("starts over when the account is used or enabled after the warning", () => {
    expect(inactivityStep(usage({ warnedAt: day(76), lastActiveAt: day(80) }), day(95))).toBe("none");
    expect(inactivityStep(usage({ warnedAt: day(76), lastEnabledAt: day(120) }), day(121))).toBe("none");
    expect(inactivityStep(usage({ warnedAt: day(76), lastActiveAt: day(80) }), day(156))).toBe("warn");
  });

  it("never touches admins", () => {
    expect(inactivityStep(usage({ role: "ADMIN", warnedAt: day(1) }), day(1000))).toBe("none");
  });

  it("counts accounts with no recorded activity from the day recording began", () => {
    const u = usage({ lastActiveAt: null });
    expect(inactivityStep(u, new Date("2027-03-10T07:00:00Z"))).toBe("none");
    expect(inactivityStep(u, new Date("2027-03-11T07:00:00Z"))).toBe("warn");
  });
});

it("escapes the name in the email", () => {
  const email = buildInactivityEmail({ name: "<b>Pat</b>", disableDateLabel: "June 1, 2027", loginUrl: "https://x.test/login" });
  expect(email.html).toContain("&lt;b&gt;Pat");
  expect(email.text).toContain("https://x.test/login");
});
