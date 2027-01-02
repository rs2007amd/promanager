import { expect, it } from "vitest";
import { formatMoment } from "@/components/local-time";
import { buildInactivityEmail } from "./inactivity-email";
import { buildHasAccountEmail, buildInviteEmail, buildTenantHasAccountEmail, buildTenantInviteEmail } from "./invite-email";
import { buildContractorNews, buildJobEmail, buildVisitEmail, buildVisitOffEmail } from "./job-email";
import { buildDisabledEmail, buildLoginLinkEmail, buildResetEmail } from "./login-link";
import { buildAlreadySignedUpEmail, buildSignupEmail, buildTrialReminder } from "./plan-email";
import { buildReminderEmail } from "./reminder-email";

const company = "Acme Homes";
const url = "https://x.test/go";
const name = "Ann";
const place = { state: "NY", zip: "10001" };
const visit = { date: new Date("2027-01-08T00:00:00Z"), start: 540, end: 600 };
const job = { company, title: "Leak" };
const reminder = { tenantName: name, amount: 900, label: "January 2027", isRent: true, dueDateLabel: "Jan 5, 2027", unitLabel: "Home, Unit 1", payUrl: url, companyName: company, payOnline: true };

it("fills in every blank in the emails", () => {
  const about = { inviter: "Pat", company };
  const invite = { ...about, url, days: 7 };
  const mails = [
    buildInviteEmail(invite), buildTenantInviteEmail(invite), buildHasAccountEmail(about), buildTenantHasAccountEmail(about),
    ...(["scheduled", "changed", "cancelled"] as const).map((news) => buildVisitEmail({ ...job, news, visit, home: "Home" })),
    ...[visit, null].flatMap((v) => [true, false].map((updated) => buildJobEmail({ ...job, visit: v, url, updated }))),
    ...[true, false].map((stillAssigned) => buildVisitOffEmail({ company, address: "1 Main", visit, stillAssigned })),
    ...(["confirmed", "done"] as const).map((news) => buildContractorNews({ news, contractor: "Joe", title: "Leak", home: "Home", visit, requestId: "r1" })),
    buildLoginLinkEmail({ name, url }), buildResetEmail({ name, url }), ...(["sign-in", "reset"] as const).map((kind) => buildDisabledEmail({ name, kind })),
    buildInactivityEmail({ name, disableDateLabel: "January 8, 2027", loginUrl: url }),
    buildSignupEmail(url, 24), buildAlreadySignedUpEmail(), ...[1, 9].map((units) => buildTrialReminder({ company, trialEndsAt: visit.date, units, now: new Date("2027-01-01T00:00:00Z"), place })),
    ...(["BEFORE_DUE", "ON_DUE", "OVERDUE"] as const).flatMap((kind) => [buildReminderEmail({ ...reminder, kind }), buildReminderEmail({ ...reminder, kind, isRent: false, verifyBank: true }), buildReminderEmail({ ...reminder, kind, payUrl: null, note: "Note" })]),
    buildReminderEmail({ ...reminder, kind: "ON_DUE", contactEmail: "help@acme.test" }), buildDisabledEmail({ name, kind: "reset", contact: company }),
  ];
  for (const { subject, text, html } of mails) expect(subject + text + html).not.toMatch(/\$\{|\bundefined\b|\bnull\b|\bNaN\b|\[object/);
  expect(buildTenantHasAccountEmail(about).text).toContain(`If it is with ${company}, just sign in.`);
});

it("shows the day a link ends where the viewer is", () => {
  const ends = new Date("2027-01-09T02:43:00Z"); // 9:43 PM on Jan 8 in New York
  expect(formatMoment(ends, true, "America/New_York")).toBe("Jan 8, 2027");
  expect(formatMoment(ends, true, "UTC")).toBe("Jan 9, 2027");
  // An email goes by where the company is
  expect(buildTrialReminder({ company, trialEndsAt: ends, units: 1, now: new Date("2027-01-02T12:00:00Z"), place }).text).toContain("ends on January 8, 2027.");
});
