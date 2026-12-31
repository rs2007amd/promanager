"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { refuseReadOnly, requireManager, requireManagerFilters } from "@/lib/authz";
import { money } from "@/lib/charges";
import { monthStart } from "@/lib/dates";
import { Prisma } from "@/lib/generated/prisma/client";
import { firstCharge } from "@/lib/leases";
import { getArchivedUnits, getPlan } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { closeCheckoutSession, getStripe } from "@/lib/stripe";
import type { FormState } from "@/lib/form-state";
import { PAYMENT_METHODS, chargeSchema, leaseSchema } from "@/lib/validation/tenant-lease";

function toValues(formData: FormData) {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") values[key] = value;
  }
  return values;
}

function refresh(leaseId?: string) {
  revalidatePath("/manager");
  revalidatePath("/manager/leases");
  revalidatePath("/manager/tenants");
  revalidatePath("/manager/properties");
  revalidatePath("/tenant");
  revalidatePath("/tenant/payments");
  if (leaseId) revalidatePath(`/manager/leases/${leaseId}`);
}

export async function createLease(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const mine = await requireManagerFilters();
  const refused = await refuseReadOnly(mine);
  if (refused) return refused;
  const values = toValues(formData);

  const parsed = leaseSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      error: "Please fix the highlighted fields.",
      fieldErrors: z.flattenError(parsed.error).fieldErrors,
      values,
    };
  }
  const d = parsed.data;

  const now = new Date();
  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  if (d.endDate < today) {
    return {
      error: "Please fix the highlighted fields.",
      fieldErrors: { endDate: ["The end date can't be in the past."] },
      values,
    };
  }

  const [tenant, unit, activeLease] = await Promise.all([
    prisma.tenant.findUnique({ where: { ...mine.tenant, id: d.tenantId }, select: { id: true } }),
    prisma.unit.findUnique({ where: { ...mine.unit, id: d.unitId }, select: { id: true } }),
    prisma.lease.findFirst({
      where: { tenantId: d.tenantId, status: "ACTIVE" },
      select: { id: true },
    }),
  ]);
  if (!tenant) return { error: "Tenant not found.", values };
  if (!unit) return { error: "Unit not found.", values };
  if ((await getArchivedUnits(mine.companyId)).has(d.unitId)) return { error: "This unit is archived. Restore it first.", values };
  if (activeLease) {
    return { error: "This tenant already has an active lease.", values };
  }

  // Before the migration has run nothing can be archived
  const canBeArchived = !!(await getPlan(mine.companyId));

  const lease = await prisma.$transaction(async (tx) => {
    // Claim the unit only if it is still vacant, so two leases can't collide
    const claimed = await tx.unit.updateMany({
      where: { ...mine.unit, id: d.unitId, status: "VACANT" },
      data: { status: "OCCUPIED" },
    });
    if (claimed.count === 0) return null;
    // Archived at the same moment
    if (canBeArchived && (await tx.archivedUnit.count({ where: { unitId: d.unitId } })) > 0) {
      await tx.unit.update({ where: { id: d.unitId }, data: { status: "VACANT" } });
      return null;
    }

    const created = await tx.lease.create({
      data: {
        tenantId: d.tenantId,
        unitId: d.unitId,
        startDate: d.startDate,
        endDate: d.endDate,
        rentAmount: d.rentAmount,
        securityDeposit: d.securityDeposit,
        dueDay: d.dueDay,
        status: "ACTIVE",
      },
    });

    // First rent charge: this month, or the start month for a future lease.
    // Prorated, and due on the start date, when the lease starts mid-month.
    const charge = firstCharge(d, now);
    await tx.payment.create({
      data: {
        leaseId: created.id,
        amount: charge.amount,
        periodMonth: charge.periodMonth,
        dueDate: charge.dueDate,
        status: "PENDING",
      },
    });

    return created;
  });

  if (!lease) {
    return { error: "That unit is no longer vacant.", values };
  }

  refresh();
  redirect(`/manager/leases/${lease.id}`);
}

export async function endLease(leaseId: string, _prev: FormState): Promise<FormState> {
  const mine = await requireManagerFilters();

  const lease = await prisma.lease.findUnique({
    where: { ...mine.lease, id: leaseId },
    select: { id: true, unitId: true, status: true },
  });
  if (!lease) return { error: "Lease not found." };
  if (lease.status !== "ACTIVE") return { error: "This lease has already ended." };

  const currentMonth = monthStart();

  await prisma.$transaction([
    prisma.lease.update({ where: { id: leaseId }, data: { status: "ENDED" } }),
    prisma.unit.update({ where: { id: lease.unitId }, data: { status: "VACANT" } }),
    // Remove rent for months after this one, which will never be owed. One-off
    // charges have no month and stay.
    prisma.payment.deleteMany({
      where: { leaseId, status: "PENDING", periodMonth: { gt: currentMonth } },
    }),
  ]);

  refresh(leaseId);
  return { ok: true, message: "Lease ended. The unit is vacant again." };
}

// Also for a lease that has ended, for example for damage found afterwards
export async function addCharge(leaseId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const mine = await requireManagerFilters();
  const { user } = await requireManager();
  const refused = await refuseReadOnly(mine);
  if (refused) return refused;
  const values = toValues(formData);

  const parsed = chargeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { error: "Please fix the highlighted fields.", fieldErrors: z.flattenError(parsed.error).fieldErrors, values };
  }
  const { description, amount, dueDate } = parsed.data;

  const lease = await prisma.lease.findUnique({ where: { ...mine.lease, id: leaseId }, select: { id: true } });
  if (!lease) return { error: "Lease not found.", values };

  try {
    await prisma.payment.create({
      data: { leaseId: lease.id, amount, dueDate, oneOff: { create: { description, addedById: user.id, addedByName: user.name ?? "A manager" } } },
    });
  } catch (error) {
    // The minutes before the migration has run: a month is still required
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2011", "P2021"].includes(error.code)) {
      return { error: "This isn't ready yet. Try again in a few minutes.", values };
    }
    throw error;
  }

  refresh(lease.id);
  return { ok: true, message: `Added: ${description}, ${money(amount)}.` };
}

export async function markPaymentPaid(
  paymentId: string,
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const mine = await requireManagerFilters();

  const method = z.enum(PAYMENT_METHODS).safeParse(formData.get("method"));
  if (!method.success) return { error: "Choose a payment method." };

  const payment = await prisma.payment.findUnique({
    where: { ...mine.payment, id: paymentId },
    select: { leaseId: true, status: true, stripeSessionId: true },
  });
  if (!payment) return { error: "Charge not found." };
  if (payment.status === "PAID") return { error: "Already marked as paid." };

  // If the tenant has a Stripe Checkout page open for this charge, close it
  // first so they can't also pay online. Charges with no Checkout session
  // (always the case before Stripe is set up) skip this, and so do FAILED ones:
  // their page expired or its bank payment failed, so it can't take money.
  if (payment.stripeSessionId && payment.status !== "FAILED") {
    let checkout: "closed" | "completed";
    try {
      checkout = await closeCheckoutSession(getStripe(), payment.stripeSessionId);
    } catch {
      return { error: "Couldn't reach Stripe to check for an online payment. Try again." };
    }
    if (checkout === "completed") {
      refresh(payment.leaseId);
      return {
        error:
          "The tenant has already paid this online. It will show as paid once Stripe confirms it.",
      };
    }
  }

  // Only marks it if a Stripe payment didn't land in the meantime
  const updated = await prisma.payment.updateMany({
    where: { ...mine.payment, id: paymentId, status: { not: "PAID" } },
    data: { status: "PAID", paidAt: new Date(), method: method.data },
  });

  refresh(payment.leaseId);
  if (updated.count === 0) return { error: "Already marked as paid." };
  return { ok: true };
}
