import { syncBilling } from "./billing";
import { getCompanyPlace } from "./company-place";
import { sendEmail } from "./email";
import type { Prisma } from "./generated/prisma/client";
import { buildTrialReminder } from "./plan-email";
import { dueReminder } from "./plan-rules";
import { BY_APP, countUnits, settlePlan, startTrial } from "./plans";
import { prisma } from "./prisma";

// Once a day: trials that ended, reminders, and anything Stripe didn't get.
// Safe to run twice. A problem with one company doesn't stop the others.
export async function runPlans(now = new Date(), only: Prisma.CompanyWhereInput = {}) {
  const result = { companies: 0, reminders: 0, failed: 0 };
  const companies = await prisma.company.findMany({
    where: only,
    select: { id: true, name: true, disabled: true, plan: true, owner: { select: { email: true } } },
  });

  for (const company of companies) {
    if (company.plan?.status === "INTERNAL") continue;
    result.companies++;
    try {
      // Added in the minutes before the migration ran
      if (!company.plan) await prisma.$transaction((tx) => startTrial(tx, company.id, BY_APP, now));
      const synced = await syncBilling(company.id).then(() => true, (error) => {
        console.error("[billing] The daily sync failed for company", company.id, error);
        return false;
      });
      if (!synced) result.failed++;
      const plan = await settlePlan(company.id, now);
      if (plan?.status === "TRIAL" && !company.disabled) result.reminders += await remind(company, now);
    } catch (error) {
      console.error("The plan could not be checked for company", company.id, error);
      result.failed++;
    }
  }
  return result;
}

async function remind(company: { id: string; name: string; owner: { email: string | null } | null }, now: Date): Promise<number> {
  const { id: companyId, name } = company;
  const plan = await prisma.companyPlan.findUniqueOrThrow({ where: { companyId } });
  const which = dueReminder(plan, now);
  if (!which) return 0;

  // Noted first, so two runs at once can't both send it
  const field = which === "first" ? "firstReminderAt" : "secondReminderAt";
  const { count } = await prisma.companyPlan.updateMany({ where: { companyId, [field]: null }, data: { [field]: now } });
  if (count === 0) return 0;

  const to = company.owner ? [company.owner.email!] : await managersOf(companyId);
  const message = buildTrialReminder({ company: name, trialEndsAt: plan.trialEndsAt!, units: await countUnits(prisma, companyId), now, place: await getCompanyPlace(companyId) });
  let sent = 0;
  try {
    for (const email of to) if ((await sendEmail({ to: email, ...message })).sent) sent++;
  } finally {
    // Tried again tomorrow, unless someone got it
    if (sent === 0) await prisma.companyPlan.updateMany({ where: { companyId }, data: { [field]: null } });
  }
  return sent;
}

async function managersOf(companyId: string) {
  const rows = await prisma.user.findMany({
    where: { companyId, role: "MANAGER", NOT: { accountState: { disabledAt: { not: null } } } },
    select: { email: true },
  });
  return rows.map((r) => r.email!);
}
