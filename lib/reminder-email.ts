import { contactOf } from "./company-contact";
import type { ReminderKindName } from "./reminders";

export type ReminderEmailInput = {
  kind: ReminderKindName;
  tenantName: string;
  amount: number;
  label: string; // the month, for example "November 2026", or what a one-off charge is for
  isRent: boolean; // false for a one-off charge
  dueDateLabel: string; // for example "Nov 5, 2026"
  unitLabel: string; // for example "Oak Street Apartments, Unit 1A"
  payUrl: string | null; // none for a tenant who can't sign in yet
  note?: string; // what they can do instead
  companyName: string;
  contactEmail?: string; // the company's, if it set one
  payOnline: boolean; // whether the company takes rent online
  verifyBank?: boolean; // a bank payment is waiting for the tenant to verify the account
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildReminderEmail(input: ReminderEmailInput) {
  const money = `$${input.amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

  const what = input.isRent ? `Your rent for ${input.label}` : `Your charge for "${input.label}"`;

  let subject: string;
  let intro: string;

  if (input.kind === "BEFORE_DUE") {
    subject = `${input.isRent ? "Rent" : "Payment"} reminder: ${money} due ${input.dueDateLabel}`;
    intro = `${what} (${money}) is due on ${input.dueDateLabel}.`;
  } else if (input.kind === "ON_DUE") {
    subject = `${input.isRent ? "Rent" : "Payment"} due today: ${money}`;
    intro = `${what} (${money}) is due today.`;
  } else {
    subject = `${input.isRent ? "Rent payment" : "Payment"} overdue: ${money} for ${input.label}`;
    intro = `Our records show ${what.replace("Your", "your")} (${money}), which was due on ${input.dueDateLabel}, has not been paid yet. If you have already paid, please let your property manager know.`;
  }

  const verify = input.verifyBank
    ? "You started a bank payment, but it isn't sent until you verify your bank account. Open your payments to verify it, or to pay another way."
    : null;
  const linkLabel = verify ? "Verify your bank account to finish paying" : input.payOnline ? "Pay online or view your payments" : "View your payments";

  const questions = input.contactEmail
    ? `Questions? Contact ${contactOf(input.companyName, input.contactEmail)}.`
    : "Contact your property manager if you have any questions.";

  const text = [
    `Hello ${input.tenantName},`,
    "",
    intro,
    ...(verify ? [verify] : []),
    `Home: ${input.unitLabel}`,
    "",
    ...(input.payUrl ? [`${linkLabel}: ${input.payUrl}`, ""] : []),
    ...(input.note ? [input.note, ""] : []),
    questions,
    "",
    input.companyName,
  ].join("\n");

  const html = `<div style="font-family: Arial, sans-serif; max-width: 520px; line-height: 1.5;">
<p>Hello ${escapeHtml(input.tenantName)},</p>
<p>${escapeHtml(intro)}</p>${verify ? `\n<p>${escapeHtml(verify)}</p>` : ""}
<p>Home: ${escapeHtml(input.unitLabel)}</p>
${input.payUrl ? `<p><a href="${escapeHtml(input.payUrl)}">${linkLabel}</a></p>\n` : ""}${input.note ? `<p>${escapeHtml(input.note)}</p>\n` : ""}<p style="color: #555;">${escapeHtml(questions)}</p>
<p>${escapeHtml(input.companyName)}</p>
</div>`;

  return { subject, text, html };
}
