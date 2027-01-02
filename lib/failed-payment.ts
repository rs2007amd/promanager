import { nameCharges } from "./charges";
import { contactOf, getContactEmail } from "./company-contact";
import { sendEmail } from "./email";
import { build } from "./invite-email";
import { prisma } from "./prisma";
import { getContact } from "./tenant-contact";

// Tells the tenant, and every active manager who has the property, that a bank
// payment failed. Days have passed since the tenant sent it, so nobody
// is looking at the page. Never throws: the charge is already saved as failed,
// and one email that doesn't arrive must not hold up the others.
export async function tellPaymentFailed(sessionId: string): Promise<void> {
  try {
    const payment = await prisma.payment.findUniqueOrThrow({
      where: { stripeSessionId: sessionId },
      include: {
        lease: {
          include: {
            unit: { include: { property: { include: { company: { include: { disabled: true } } } } } },
          },
        },
      },
    });
    const { tenantId, unit } = payment.lease;
    const tenant = await getContact(tenantId);
    const { property } = unit;
    const { company } = property;

    const money = `$${Number(payment.amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const label = (await nameCharges([payment])).get(payment.id)!;
    const isRent = !!payment.periodMonth;
    const unpaid = `didn't go through, so this ${isRent ? "rent" : "charge"} is still unpaid.`;
    const home = `Home: ${property.name}, Unit ${unit.unitNumber}`;
    const site = (process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || "http://localhost:3000").replace(/\/+$/, "");
    const canPay = company.onlinePayments && !company.disabled;

    if (tenant.email) await trySend(tenant.email, build(
      `Your ${isRent ? "rent " : ""}payment failed: ${money} for ${label}`,
      [
        `Your bank payment of ${money} for ${label} ${unpaid}`,
        home,
        canPay ? "You can try again, or pay by card instead." : `Please contact ${company.name} about how to pay.`,
      ],
      { label: canPay ? (isRent ? "Pay rent" : "Pay now") : "View your payments", url: `${site}/tenant/payments` },
      `Your bank can tell you why it failed. Other questions? Contact ${contactOf(company.name, await getContactEmail(company.id))}.`
    ));

    // The managers of a disabled company can't sign in
    if (company.disabled) return;
    const managers = await prisma.user.findMany({
      where: {
        role: "MANAGER",
        companyId: company.id,
        NOT: { accountState: { disabledAt: { not: null } } },
        OR: [{ managerLimit: null }, { propertyAccess: { some: { propertyId: property.id } } }],
      },
      select: { email: true },
    });
    const news = build(
      `${isRent ? "Rent payment" : "Payment"} failed: ${tenant.name}, ${label}`,
      [
        `The bank payment of ${money} from ${tenant.name} for ${label} ${unpaid}`,
        home,
        canPay ? "We told the tenant, who can pay again online. You can also record a payment yourself." : "We told the tenant. You can record a payment yourself.",
      ],
      { label: "See the lease", url: `${site}/manager/leases/${payment.leaseId}` }
    );
    for (const { email } of managers) await trySend(email!, news);
  } catch (error) {
    console.error("Nobody could be told about a failed rent payment", sessionId, error);
  }
}

async function trySend(to: string, message: ReturnType<typeof build>): Promise<void> {
  try {
    await sendEmail({ to, ...message });
  } catch (error) {
    console.error("An email about a failed rent payment could not be sent", error);
  }
}
