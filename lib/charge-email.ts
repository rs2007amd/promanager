import { money } from "./charges";
import { sendEmail } from "./email";
import { build } from "./invite-email";
import { prisma } from "./prisma";

// Tells the tenant that a one-off charge was added or cancelled. Returns whether
// the email was sent, and never throws: the charge itself is already saved.
export async function tellTenantAboutCharge(
  news: "added" | "cancelled",
  leaseId: string,
  charge: { description: string; amount: number; dueDate: Date }
): Promise<boolean> {
  try {
    const { tenant, unit } = await prisma.lease.findUniqueOrThrow({
      where: { id: leaseId },
      include: {
        tenant: { select: { user: { select: { email: true } } } },
        unit: { include: { property: { include: { company: { select: { name: true, onlinePayments: true } } } } } },
      },
    });
    const { company } = unit.property;
    const amount = money(charge.amount);
    const due = charge.dueDate.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" });
    const details = [`For: ${charge.description}`, `Amount: ${amount}`, `Due: ${due}`, `Home: ${unit.property.name}, Unit ${unit.unitNumber}`];
    const url = `${(process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || "http://localhost:3000").replace(/\/+$/, "")}/tenant/payments`;
    const questions = `Questions? Contact ${company.name}.`;

    const message =
      news === "added"
        ? build(
            `New charge: ${amount} for ${charge.description}`,
            [`${company.name} added a charge to your account.`, ...details, ...(company.onlinePayments ? [] : [`Please pay ${company.name} directly.`])],
            { label: company.onlinePayments ? "Pay now" : "View your payments", url },
            questions
          )
        : build(`Charge cancelled: ${amount} for ${charge.description}`, [`${company.name} cancelled this charge. You don't need to pay it.`, ...details], undefined, questions);
    return (await sendEmail({ to: tenant.user.email, ...message })).sent;
  } catch (error) {
    console.error("The tenant could not be told about a charge", leaseId, error);
    return false;
  }
}
