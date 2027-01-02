"use server";

import { Prisma } from "@/lib/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { refuseReadOnly, requireManagerFilters } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import type { FormState } from "@/lib/form-state";
import { getContact } from "@/lib/tenant-contact";
import { addWithoutInviting, cancelTenantInvitation, inviteTenant, type SendResult } from "@/lib/tenant-invites";
import { TENANT_RESET_HOURS, sendTenantReset } from "@/lib/tenant-reset";
import { invitedTenantSchema, tenantSchema } from "@/lib/validation/tenant-lease";

function toValues(formData: FormData) {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") values[key] = value;
  }
  return values;
}

function invalid(formData: FormData, error: z.ZodError): FormState {
  return {
    error: "Please fix the highlighted fields.",
    fieldErrors: z.flattenError(error).fieldErrors,
    values: toValues(formData),
  };
}

function isDuplicate(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

// They may belong to another company, so this can't say whose account it is
function duplicateEmail(formData: FormData): FormState {
  return {
    error: "Please fix the highlighted fields.",
    fieldErrors: {
      email: ["An account with this email already exists. If you can't find them in your list, ask an admin."],
    },
    values: toValues(formData),
  };
}

function refresh(tenantId?: string) {
  revalidatePath("/manager/tenants");
  if (tenantId) revalidatePath(`/manager/tenants/${tenantId}`);
}

export async function createTenant(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const mine = await requireManagerFilters();
  const refused = await refuseReadOnly(mine);
  if (refused) return refused;

  let tenantId: string;
  let message: string;
  if (formData.get("how") === "without") {
    const parsed = tenantSchema.omit({ email: true }).safeParse(Object.fromEntries(formData));
    if (!parsed.success) return invalid(formData, parsed.error);
    const result = await addWithoutInviting(mine, parsed.data);
    if (!result.ok) return { error: messages[result.reason], values: toValues(formData) };
    tenantId = result.tenantId;
    message = `${parsed.data.name} was added, without a login.`;
  } else {
    const parsed = invitedTenantSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return invalid(formData, parsed.error);
    const result = await inviteTenant(mine, parsed.data);
    if (!result.ok) return notSent(result, formData);
    tenantId = result.tenantId;
    message = `Invitation sent to ${result.email}.`;
  }

  refresh();
  // They were in the middle of adding a lease
  if (formData.get("next") === "lease") redirect(`/manager/leases/new?tenant=${tenantId}`);
  return { ok: true, message };
}

const messages = {
  not_ready: "The site is still being updated. Try again in a few minutes.",
  not_found: "Tenant not found.",
  joined: "This tenant uses their account already, or it is turned off. Reload the page.",
  no_email: "Enter an email address.",
  too_many: "Too many invitations today. Try again tomorrow.",
  not_sent: "The email couldn't be sent, so nobody was invited. Check the address and try again.",
};

function notSent(result: Extract<SendResult, { ok: false }>, formData?: FormData): FormState {
  const values = formData && toValues(formData);
  if (result.reason !== "yours") return { error: messages[result.reason], values };
  const text = `You already have a tenant with this email: ${result.tenant}.`;
  return formData?.has("email") ? { error: "Please fix the highlighted fields.", fieldErrors: { email: [text] }, values } : { error: text };
}

// For a tenant who is there already: again, at another address, or for the first time
export async function sendTenantInvitation(tenantId: string, _prev: FormState, formData?: FormData): Promise<FormState> {
  const mine = await requireManagerFilters();
  const refused = await refuseReadOnly(mine);
  if (refused) return refused;

  let email: string | undefined;
  if (formData?.has("email")) {
    const parsed = tenantSchema.pick({ email: true }).safeParse(Object.fromEntries(formData));
    if (!parsed.success) return invalid(formData, parsed.error);
    email = parsed.data.email;
  }
  const result = await inviteTenant(mine, { tenantId: String(tenantId), email });
  if (!result.ok) return notSent(result, formData);
  refresh(tenantId);
  return { ok: true, message: `Invitation sent to ${result.email}. Only the newest link works.` };
}

export async function cancelTenantInvite(tenantId: string, _prev: FormState): Promise<FormState> {
  const mine = await requireManagerFilters();
  const result = await cancelTenantInvitation(mine, String(tenantId));
  if (result === "not_ready") return { error: messages.not_ready };
  if (result === "gone") return { error: "This invitation was already accepted or cancelled. Reload the page." };
  refresh(tenantId);
  return { ok: true };
}

export async function updateTenant(
  tenantId: string,
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const mine = await requireManagerFilters();
  const refused = await refuseReadOnly(mine);
  if (refused) return refused;

  const tenant = await prisma.tenant.findUnique({
    where: { ...mine.editableTenant, id: tenantId },
    select: { userId: true, user: { select: { email: true } } },
  });
  if (!tenant) return { error: "Tenant not found." };

  // Without a login, their address is only changed by inviting them
  const { hasLogin, status } = await getContact(tenantId);
  const fields = Object.fromEntries(formData);
  const parsed = hasLogin
    ? tenantSchema.safeParse(fields)
    : (status === "NO_LOGIN" ? tenantSchema : invitedTenantSchema).omit({ email: true }).safeParse(fields);
  if (!parsed.success) return invalid(formData, parsed.error);
  const { phone, ...user } = parsed.data;

  try {
    await prisma.$transaction([
      prisma.user.update({
        where: { id: tenant.userId },
        data: user,
      }),
      prisma.tenant.update({
        where: { id: tenantId },
        data: { phone },
      }),
      // Links sent to the address they had before stop working
      ...("email" in user && user.email !== tenant.user.email ? [prisma.loginToken.deleteMany({ where: { userId: tenant.userId } })] : []),
    ]);
  } catch (e) {
    if (isDuplicate(e)) return duplicateEmail(formData);
    throw e;
  }

  refresh(tenantId);
  return { ok: true };
}

const resetMessages = {
  not_found: "Tenant not found.",
  no_login: "This tenant has no login yet. Send them an invitation instead.",
  disabled: "This tenant's account is turned off, so they can't sign in. Only an admin can turn it on again.",
  too_many: "Too many password reset emails to this tenant today. Try again tomorrow.",
  not_sent: "The email couldn't be sent. Try again later.",
};

export async function sendPasswordReset(tenantId: string, _prev: FormState): Promise<FormState> {
  const result = await sendTenantReset(await requireManagerFilters(), String(tenantId));
  if (!result.ok) return { error: resetMessages[result.reason] };
  return { ok: true, message: `Password reset email sent to ${result.email}. The link works once, for ${TENANT_RESET_HOURS} hours.` };
}

// `hadLogin` is what the page said, so nobody deletes a login they weren't told about
export async function deleteTenant(
  tenantId: string,
  hadLogin: boolean,
  _prev: FormState
): Promise<FormState> {
  const mine = await requireManagerFilters();

  const tenant = await prisma.tenant.findUnique({
    where: { ...mine.editableTenant, id: tenantId },
    include: { _count: { select: { leases: true, requests: true } } },
  });
  if (!tenant) return { error: "Tenant not found." };

  if (tenant._count.leases > 0 || tenant._count.requests > 0) {
    return {
      error: "This tenant has lease or maintenance history, so it can't be deleted.",
    };
  }

  // Deleting the user also removes the tenant record and its invitation. Only
  // ever this tenant's own user: someone else's account with the invited address
  // isn't connected to it. A user without an address has no login.
  const { count } = await prisma.user.deleteMany({
    where: { id: tenant.userId, role: "TENANT", companyId: mine.companyId, ...(!hadLogin && { email: null }) },
  });
  if (count === 0) return { error: "This tenant has changed. Reload the page and try again." };
  refresh();
  redirect("/manager/tenants");
}
