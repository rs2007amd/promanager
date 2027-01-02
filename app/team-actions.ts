"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSignedIn } from "@/lib/authz";
import type { FormState } from "@/lib/form-state";
import { readAccess } from "@/lib/read-access";
import { cancelInvitation, inviteManager, removeFromCompany, resendInvitation, setContactEmail } from "@/lib/team";
import { managerSchema } from "@/lib/validation/tenant-lease";

// For a company's owner, and for admins. The company comes from the page, so
// lib/team.ts checks every time that this person may manage it.

const messages = {
  forbidden: "Only the company's owner or an admin can do this.",
  not_ready: "The site is still being updated. Try again in a few minutes.",
  company_disabled: "This company is disabled. Enable it first.",
  read_only: "The company is read-only, so nobody can be invited. The owner can subscribe on the Billing page.",
  member: "This person is already a manager here.",
  tenant: "This email belongs to one of the company's tenants. Use another one.",
  account_disabled: "This manager's account is disabled. Only an admin can enable it.",
  has_account: "This email already has an account that isn't in this company. An account can't be in two companies, so use another email.",
  too_many: "Too many invitations today. Try again tomorrow.",
  not_sent: "The email couldn't be sent, so nobody was invited. Check the address and try again.",
  gone: "This invitation was already accepted or cancelled. Reload the page.",
  not_found: "Manager not found.",
  self: "You can't remove yourself.",
  owner: "The owner can't be removed. An admin has to choose another owner first.",
  already: "This manager can't sign in any more. Reload the page.",
};

const aboutEmail = ["member", "tenant", "account_disabled", "has_account"];

function refresh() {
  revalidatePath("/manager", "layout");
  revalidatePath("/admin", "layout");
}

export async function sendInvitation(companyId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requireSignedIn();
  const values = { email: String(formData.get("email") ?? "") };
  const refuse = (text: string): FormState => ({ error: "Please fix the highlighted fields.", fieldErrors: { email: [text] }, values });

  const parsed = managerSchema.pick({ email: true }).safeParse(values);
  if (!parsed.success) return refuse(z.flattenError(parsed.error).fieldErrors.email?.[0] ?? "Enter a valid email address");
  const selected = readAccess(formData);
  if (selected === undefined) return { error: "Choose which properties they can work with.", values };
  // It starts on "selected" with nothing ticked, which is easy to miss
  if (selected?.length === 0 && formData.has("shown")) return { error: "Tick at least one property, or choose all properties.", values };

  const { email } = parsed.data;
  const result = await inviteManager({ actorId: user.id, companyId: String(companyId), email, selected });
  if (result !== "ok") return aboutEmail.includes(result) ? refuse(messages[result]) : { error: messages[result], values };
  refresh();
  return { ok: true, message: `Invitation sent to ${email}.` };
}

export async function saveContactEmail(companyId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { user } = await requireSignedIn();
  const values = { contactEmail: String(formData.get("contactEmail") ?? "").trim() };
  const parsed = managerSchema.shape.email.safeParse(values.contactEmail);
  if (values.contactEmail && (!parsed.success || values.contactEmail.length > 254)) {
    return { error: "Please fix the highlighted fields.", fieldErrors: { contactEmail: ["Enter a valid email address"] }, values };
  }
  const email = parsed.success ? parsed.data : null;
  const result = await setContactEmail(user.id, String(companyId), email);
  if (result !== "ok") return { error: messages[result], values };
  refresh();
  return { ok: true, message: email ? `Saved. Emails to tenants now show ${email}.` : "Saved. Emails to tenants show only the company's name.", values: { contactEmail: email ?? "" } };
}

export async function sendAgain(companyId: string, id: string, _prev: FormState): Promise<FormState> {
  const { user } = await requireSignedIn();
  const result = await resendInvitation(user.id, String(companyId), String(id));
  if (result !== "ok") return { error: messages[result] };
  refresh();
  return { ok: true, message: "Sent again. Only the newest link works." };
}

export async function cancelInvite(companyId: string, id: string, _prev: FormState): Promise<FormState> {
  const { user } = await requireSignedIn();
  const result = await cancelInvitation(user.id, String(companyId), String(id));
  if (result !== "ok") return { error: messages[result] };
  refresh();
  return { ok: true };
}

export async function removeTeamManager(companyId: string, userId: string, _prev: FormState): Promise<FormState> {
  const { user } = await requireSignedIn();
  const result = await removeFromCompany({ actorId: user.id, companyId: String(companyId), userId: String(userId) });
  if (result !== "ok") return { error: messages[result] };
  refresh();
  return { ok: true };
}
