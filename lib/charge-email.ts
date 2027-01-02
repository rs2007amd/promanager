import { money } from "./charges";
import { contactOf, getContactEmail } from "./company-contact";
import { sendEmail } from "./email";
import { build } from "./invite-email";
import { prisma } from "./prisma";
import { getContact, noLoginYet } from "./tenant-contact";

// Tells the tenant that a one-off charge was added or cancelled. Returns whether
// the email was sent, and never throws: the charge itself is already saved.
export async function tellTenantAboutCharge(
  news: "added" | "cancelled",
  leaseId: string,
  charge: { description: string; amount: number; dueDate: Date }
): Promise<boolean> {
  try {
    const { tenantId, unit } = await prisma.lease.findUniqueOrThrow({
      where: { id: leaseId },
      include: {
        unit: { include: { property: { include: { company: { select: { name: true, onlinePayments: true } } } } } },
      },
    });
    const contact = await getContact(tenantId);
    if (!contact.email) return false;
    const { company } = unit.property;
    const amount = money(charge.amount);
    const due = charge.dueDate.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" });
    const details = [`For: ${charge.description}`, `Amount: ${amount}`, `Due: ${due}`, `Home: ${unit.property.name}, Unit ${unit.unitNumber}`];
    const url = `${(process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || "http://localhost:3000").replace(/\/+$/, "")}/tenant/payments`;
    const questions = `Questions? Contact ${contactOf(company.name, await getContactEmail(unit.property.companyId))}.`;

    const message =
      news === "added"
        ? build(
            `New charge: ${amount} for ${charge.description}`,
            [`${company.name} added a charge to your account.`, ...details, ...(company.onlinePayments ? [] : [`Please pay ${company.name} directly.`]), ...(contact.hasLogin ? [] : [noLoginYet(company.name)])],
            contact.hasLogin ? { label: company.onlinePayments ? "Pay now" : "View your payments", url } : undefined,
            questions
          )
        : build(`Charge cancelled: ${amount} for ${charge.description}`, [`${company.name} cancelled this charge. You don't need to pay it.`, ...details], undefined, questions);
    return (await sendEmail({ to: contact.email, ...message })).sent;
  } catch (error) {
    console.error("The tenant could not be told about a charge", leaseId, error);
    return false;
  }
}
