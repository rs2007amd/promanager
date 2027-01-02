import { billingReady } from "./billing-stripe";
import { Prisma, type CompanyPlan } from "./generated/prisma/client";
import type { CompanyAction } from "./generated/prisma/enums";
import { FREE_UNITS, isSubscribed, nextStatus, planNames, trialEnd } from "./plan-rules";
import { prisma } from "./prisma";
import { tablesMissing } from "./property-access";

// What each company may do. lib/billing.ts keeps this in step with Stripe.

export type Tx = Prisma.TransactionClient;

// What happens by itself is recorded under these names
export const BY_APP = "PropManager";
export const BY_STRIPE = "Stripe";

// Null for a company without a plan, which only exists for the few minutes
// before the migration has run. Nothing is limited then.
export async function getPlan(companyId: string): Promise<CompanyPlan | null> {
  try {
    return await prisma.companyPlan.findUnique({ where: { companyId } });
  } catch (error) {
    if (tablesMissing(error)) return null;
    throw error;
  }
}

// Everything that changes a plan, or counts units for it, takes turns
export async function withPlan<T>(companyId: string, change: (tx: Tx, plan: CompanyPlan) => Promise<T>): Promise<T | null> {
  if (!(await getPlan(companyId))) return null;
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "companyId" FROM "CompanyPlan" WHERE "companyId" = ${companyId} FOR UPDATE`;
      const plan = await tx.companyPlan.findUnique({ where: { companyId } });
      return plan && change(tx, plan);
    },
    // Long enough for a few calls to Stripe
    { maxWait: 10_000, timeout: 45_000 }
  );
}

export const countUnits = (tx: Tx, companyId: string) => tx.unit.count({ where: { property: { companyId }, archived: null } });

// A moment in the detail is written as toISOString(), which HistoryList shows in
// the time zone of whoever is looking
export async function recordPlan(tx: Tx, companyId: string, action: CompanyAction, actorEmail: string, detail?: string) {
  const { name } = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { name: true } });
  await tx.companyEvent.create({ data: { action, companyId, companyName: name, actorEmail, detail } });
}

export async function startTrial(tx: Tx, companyId: string, actorEmail: string, now = new Date()) {
  const trialEndsAt = trialEnd(now);
  await tx.companyPlan.create({ data: { companyId, status: "TRIAL", trialEndsAt } });
  await recordPlan(tx, companyId, "TRIAL_STARTED", actorEmail, `Until ${trialEndsAt.toISOString()}`);
}

type Changes = Omit<Prisma.CompanyPlanUncheckedUpdateInput, "companyId" | "status" | "trialEndsAt" | "trialClosed"> & {
  subscriptionStatus?: string | null;
};

// Works out the plan again after something changed, and records what is
// different. Only inside withPlan.
export async function settle(tx: Tx, plan: CompanyPlan, { now = new Date(), changes = {}, by = BY_APP }: { now?: Date; changes?: Changes; by?: string } = {}) {
  if (plan.status === "INTERNAL") return plan;
  const { companyId } = plan;
  const subscriptionStatus = "subscriptionStatus" in changes ? changes.subscriptionStatus : plan.subscriptionStatus;
  const units = await countUnits(tx, companyId);
  const status = nextStatus({
    status: plan.status,
    trialEndsAt: plan.trialEndsAt,
    subscribed: isSubscribed(subscriptionStatus),
    units,
    now,
    canSubscribe: billingReady(),
  });
  const trialOver = !plan.trialClosed && !!plan.trialEndsAt && plan.trialEndsAt <= now && status !== "TRIAL";

  const after = await tx.companyPlan.update({
    where: { companyId },
    data: { ...changes, status, ...(trialOver && { trialClosed: true }) },
  });
  if (trialOver) await recordPlan(tx, companyId, "TRIAL_ENDED", BY_APP, `Now ${planNames[status]}`);
  if (status !== plan.status) {
    const detail = `${planNames[plan.status]} to ${planNames[status]}`;
    if (status === "READ_ONLY") await recordPlan(tx, companyId, "READ_ONLY_ON", by, `${units} units, and the Free plan has up to ${FREE_UNITS}`);
    else await recordPlan(tx, companyId, plan.status === "READ_ONLY" ? "READ_ONLY_OFF" : "PLAN_CHANGED", by, detail);
  }
  return after;
}

export const settlePlan = (companyId: string, now = new Date()) => withPlan(companyId, (tx, plan) => settle(tx, plan, { now }));

// The plan as it is right now. The daily job ends trials too, but may only
// come by hours later.
export async function currentPlan(companyId: string, now = new Date()): Promise<CompanyPlan | null> {
  const plan = await getPlan(companyId);
  const trialOver = plan?.trialEndsAt && plan.trialEndsAt <= now && !plan.trialClosed;
  return trialOver ? settlePlan(companyId, now) : plan;
}

// Without a way to subscribe, nobody is held to a limit
const isLocked = (plan: CompanyPlan | null) => plan?.status === "READ_ONLY" && billingReady();

export async function isReadOnly(companyId: string): Promise<boolean> {
  return isLocked(await currentPlan(companyId));
}

// What to turn off on a page. addUnit and refuseReadOnly are what really decide.
export async function getLimits(companyId: string): Promise<{ readOnly: boolean; unitsFull: boolean }> {
  const plan = await currentPlan(companyId);
  const readOnly = isLocked(plan);
  const limited = plan?.status === "FREE" && billingReady();
  return { readOnly, unitsFull: limited && (await countUnits(prisma, companyId)) >= FREE_UNITS };
}

export type UnitResult = "ok" | "limit" | "read_only";

// Adds or restores a unit if the plan has room for it. Two at the same moment
// take turns, so the second one sees the first.
export async function addUnit(companyId: string, add: (tx: Tx) => Promise<unknown>): Promise<UnitResult> {
  const result = await withPlan(companyId, async (tx, before): Promise<UnitResult> => {
    const plan = await settle(tx, before);
    if (isLocked(plan)) return "read_only";
    if (plan.status === "FREE" && billingReady() && (await countUnits(tx, companyId)) >= FREE_UNITS) return "limit";
    await add(tx);
    return "ok";
  });
  if (result) return result;
  // No plan yet
  await prisma.$transaction(async (tx) => void (await add(tx)));
  return "ok";
}

export type ArchiveResult = "ok" | "not_found" | "leased" | "already";

export async function archiveUnit(where: Prisma.UnitWhereInput & { id: string }): Promise<ArchiveResult> {
  return prisma.$transaction(async (tx) => {
    // Takes turns with a new lease for it
    await tx.$queryRaw`SELECT "id" FROM "Unit" WHERE "id" = ${where.id} FOR UPDATE`;
    const unit = await tx.unit.findFirst({
      where,
      select: { status: true, archived: true, _count: { select: { leases: { where: { status: { in: ["ACTIVE", "PENDING"] } } } } } },
    });
    if (!unit) return "not_found";
    if (unit.archived) return "already";
    if (unit.status !== "VACANT" || unit._count.leases > 0) return "leased";
    await tx.archivedUnit.create({ data: { unitId: where.id } });
    return "ok";
  });
}

// Filter for units that aren't archived. The ids are looked up first, because
// the table may not be there yet.
export async function activeUnits(companyId: string) {
  return { id: { notIn: [...(await getArchivedUnits(companyId))] } } satisfies Prisma.UnitWhereInput;
}

export async function getArchivedUnits(companyId: string): Promise<Set<string>> {
  try {
    const rows = await prisma.archivedUnit.findMany({ where: { unit: { property: { companyId } } }, select: { unitId: true } });
    return new Set(rows.map((r) => r.unitId));
  } catch (error) {
    if (tablesMissing(error)) return new Set();
    throw error;
  }
}

export type TrialResult = "ok" | "not_admin" | "not_found" | "internal" | "subscribed";

// Lets an admin give a company more time, or end its trial
export async function setTrialEnd(input: { actorId: string; companyId: string; trialEndsAt: Date }): Promise<TrialResult> {
  const { actorId, companyId, trialEndsAt } = input;
  const result = await withPlan(companyId, async (tx, plan): Promise<TrialResult> => {
    const actor = await tx.user.findUnique({
      where: { id: actorId },
      select: { email: true, role: true, accountState: { select: { disabledAt: true } } },
    });
    if (actor?.role !== "ADMIN" || actor.accountState?.disabledAt) return "not_admin";
    if (plan.status === "INTERNAL") return "internal";
    if (isSubscribed(plan.subscriptionStatus)) return "subscribed";
    const changed = await tx.companyPlan.update({
      where: { companyId },
      data: { trialEndsAt, trialClosed: false, firstReminderAt: null, secondReminderAt: null },
    });
    await recordPlan(tx, companyId, "TRIAL_CHANGED", actor.email!, `Ends ${trialEndsAt.toISOString()}`);
    await settle(tx, changed, { by: actor.email! });
    return "ok";
  });
  return result ?? "not_found";
}

// Every company's plan and number of units, for admins
export async function getAllPlans() {
  try {
    const [plans, properties] = await Promise.all([
      prisma.companyPlan.findMany(),
      prisma.property.findMany({ select: { companyId: true, _count: { select: { units: { where: { archived: null } } } } } }),
    ]);
    const units = (id: string) => properties.filter((p) => p.companyId === id).reduce((sum, p) => sum + p._count.units, 0);
    return new Map(plans.map((plan) => [plan.companyId, { plan, units: units(plan.companyId) }]));
  } catch (error) {
    if (tablesMissing(error)) return new Map<string, { plan: CompanyPlan; units: number }>();
    throw error;
  }
}
