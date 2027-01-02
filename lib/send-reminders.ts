import { Prisma } from "./generated/prisma/client";
import { refreshVerifying } from "@/lib/bank-verification";
import { nameCharges } from "@/lib/charges";
import { sendEmail } from "@/lib/email";
import { startOfDayUtc } from "@/lib/expiry";
import { getContactEmails } from "@/lib/company-contact";
import { buildReminderEmail } from "@/lib/reminder-email";
import { reminderKindFor } from "@/lib/reminders";
import { prisma } from "@/lib/prisma";
import { getContacts, noLoginYet } from "@/lib/tenant-contact";
import { todayAt } from "@/lib/time-zone";

const DAY_MS = 86_400_000;

const fmtDate = (d: Date) =>
  d.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" });

// Emails tenants about rent that is coming due, due today, or overdue.
// Tenants of a disabled company get none, nor does a charge whose bank payment
// is still clearing (PROCESSING). If that fails, its reminders go on.
// A bank account that wasn't verified (VERIFYING) has paid nothing, so those get them too.
// Tenants who were invited get them at that address, until the invitation is cancelled.
// Safe to run repeatedly: each kind of reminder is sent once per charge.
export async function sendReminders(now = new Date(), only: Prisma.CompanyWhereInput = {}) {
  const today = startOfDayUtc(now);
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  const inScope: Prisma.PaymentWhereInput = {
    lease: { status: "ACTIVE", unit: { property: { company: { AND: [only, { disabled: null }] } } } },
  };
  await refreshVerifying(inScope);

  const payments = await prisma.payment.findMany({
    where: {
      ...inScope,
      status: { notIn: ["PAID", "REFUNDED", "PROCESSING"] },
      // Wide enough for every reminder kind (3 days ahead to 14 days back), and
      // a day more, as it can be another day where the property is
      dueDate: {
        gte: new Date(today.getTime() - 15 * DAY_MS),
        lte: new Date(today.getTime() + 4 * DAY_MS),
      },
    },
    include: {
      reminders: { select: { kind: true } },
      lease: {
        include: {
          unit: {
            include: {
              property: { select: { name: true, state: true, zip: true, companyId: true, company: { select: { name: true, onlinePayments: true } } } },
            },
          },
        },
      },
    },
  });

  const [names, contacts, companyEmails] = await Promise.all([
    nameCharges(payments),
    getContacts(payments.map((p) => p.lease.tenantId)),
    getContactEmails(payments.map((p) => p.lease.unit.property.companyId)),
  ]);
  const result = { checked: payments.length, sent: 0, alreadySent: 0, notConfigured: 0, noAddress: 0, failed: 0 };

  for (const payment of payments) {
    const kind = reminderKindFor(payment.dueDate, todayAt(payment.lease.unit.property, now));
    if (!kind) continue;
    const tenant = contacts.get(payment.lease.tenantId);
    if (!tenant?.email) {
      result.noAddress++;
      continue;
    }

    if (payment.reminders.some((r) => r.kind === kind)) {
      result.alreadySent++;
      continue;
    }

    // Claim this reminder first. The unique constraint means that if two runs
    // overlap, only one of them gets to send the email.
    try {
      await prisma.reminderLog.create({ data: { paymentId: payment.id, kind } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        result.alreadySent++;
        continue;
      }
      // One charge's problem must not stop the others
      console.error("Reminder could not be started for", payment.id, e);
      result.failed++;
      continue;
    }

    const { unit } = payment.lease;
    const company = unit.property.company.name;
    const email = buildReminderEmail({
      kind,
      tenantName: tenant.name,
      amount: Number(payment.amount),
      label: names.get(payment.id)!,
      isRent: !!payment.periodMonth,
      dueDateLabel: fmtDate(payment.dueDate),
      unitLabel: `${unit.property.name}, Unit ${unit.unitNumber}`,
      payUrl: tenant.hasLogin ? `${baseUrl}/tenant/payments` : null,
      note: tenant.hasLogin ? undefined : noLoginYet(company),
      companyName: company,
      contactEmail: companyEmails.get(unit.property.companyId),
      payOnline: unit.property.company.onlinePayments,
      verifyBank: payment.status === "VERIFYING",
    });

    try {
      const { sent } = await sendEmail({ to: tenant.email, ...email });
      if (sent) {
        result.sent++;
      } else {
        // Email isn't set up yet: release the claim so it is tried again later
        await prisma.reminderLog.deleteMany({ where: { paymentId: payment.id, kind } });
        result.notConfigured++;
      }
    } catch {
      // Sending failed: release the claim so the next run retries
      await prisma.reminderLog.deleteMany({ where: { paymentId: payment.id, kind } });
      result.failed++;
    }
  }

  return result;
}
