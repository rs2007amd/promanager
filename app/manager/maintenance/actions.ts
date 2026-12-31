"use server";

import { revalidatePath } from "next/cache";
import { requireManager, requireManagerFilters } from "@/lib/authz";
import type { FormState } from "@/lib/form-state";
import { JOB_MAIL_LIMIT, assignJob, completeJob, removeJobPhoto, reopenJob, resendLink } from "@/lib/jobs";
import { tablesMissing } from "@/lib/property-access";
import { takeAttempt } from "@/lib/rate-limit";
import { readVisit } from "@/lib/visits";

// All of these work in a read-only company, like everything about repairs

const NOT_FOUND = { error: "Request not found." };
const TOO_MANY = { error: "Too many changes to this request. Try again in an hour." };

async function who() {
  const mine = await requireManagerFilters();
  const { user } = await requireManager();
  return { mine, actor: { id: user.id, name: user.name ?? "A manager" } };
}

function refresh(id: string) {
  revalidatePath("/manager/maintenance");
  revalidatePath(`/manager/maintenance/${id}`);
  revalidatePath("/tenant/maintenance");
}

export async function assignRequest(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { mine, actor } = await who();
  const read = (name: string) => String(formData.get(name) ?? "");
  const assignee = read("who") || "none";
  const input = readVisit(read("date"), read("start"), read("end"));
  if (input.error) return { error: "Please fix the highlighted fields.", fieldErrors: { [input.error.field]: [input.error.text] } };
  if (assignee === "none" && input.visit) return { error: "Choose who handles it before setting a visit." };
  if (!(await takeAttempt(JOB_MAIL_LIMIT, String(id)))) return TOO_MANY;

  const result = await assignJob(mine, actor, String(id), assignee, input.visit);
  if (!result.ok) {
    if (result.reason === "no_contractor") return { error: "Contractor not found. They may have been removed." };
    return result.reason === "completed" ? { error: "This request is completed. Reopen it first." } : NOT_FOUND;
  }
  refresh(id);
  if (!result.changed) return { ok: true, message: "Nothing changed, so nobody was emailed." };

  const { tenant, contractor, off } = result;
  const told = [
    "Saved.",
    tenant === true && "We emailed the tenant about the visit.",
    tenant === false && "We couldn't email the tenant, so please tell them about the visit.",
    contractor?.sent === true && `We emailed ${contractor.name} a link to the job.`,
    contractor?.sent === false && `We couldn't email ${contractor.name}. Try Send link again.`,
    contractor?.sent === "no_email" && `${contractor.name} has no email address, so please call them.`,
    off?.sent === true && `We emailed ${off.name} that the visit is cancelled.`,
    off?.sent === false && `We couldn't email ${off.name} that the visit is cancelled, so please tell them.`,
    off?.sent === "not_sent" && `We didn't email ${off.name} about this, so please let them know.`,
  ];
  return { ok: true, message: told.filter(Boolean).join(" ") };
}

export async function sendLinkAgain(id: string, _prev: FormState): Promise<FormState> {
  const { mine, actor } = await who();
  if (!(await takeAttempt(JOB_MAIL_LIMIT, String(id)))) return TOO_MANY;
  const result = await resendLink(mine, actor, String(id));
  if (result === "not_found") return NOT_FOUND;
  refresh(id);
  if (result === "no_email") return { error: "This contractor has no email address." };
  return result === "sent" ? { ok: true, message: "Sent. Earlier links no longer work." } : { error: "The email couldn't be sent. Please try again." };
}

export async function completeRequest(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { mine, actor } = await who();
  const text = String(formData.get("cost") ?? "").trim().replace(/^\$/, "").replace(/,/g, "");
  if (text && (!/^\d{1,7}(\.\d{1,2})?$/.test(text) || Number(text) > 1_000_000)) {
    return { error: "Please fix the highlighted fields.", fieldErrors: { cost: ["Enter an amount, like 125.50"] }, values: { cost: text } };
  }
  if ((await completeJob(mine, actor, String(id), text ? Number(text) : null)) !== "ok") return NOT_FOUND;
  refresh(id);
  return { ok: true, message: "Saved." };
}

export async function reopenRequest(id: string, _prev: FormState): Promise<FormState> {
  const { mine, actor } = await who();
  if ((await reopenJob(mine, actor, String(id))) !== "ok") return NOT_FOUND;
  refresh(id);
  return { ok: true };
}

export async function deleteJobPhoto(photoId: string, _prev: FormState): Promise<FormState> {
  const { mine, actor } = await who();
  try {
    const removed = await removeJobPhoto(mine, actor, String(photoId));
    if (!removed) return { error: "Photo not found." };
    refresh(removed.requestId);
    return { ok: true };
  } catch (error) {
    if (tablesMissing(error)) return { error: "Photos can't be removed right now. Try again in a few minutes." };
    throw error;
  }
}
