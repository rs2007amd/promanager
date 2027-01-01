import { auth } from "@/auth";
import { CreditCardIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { refreshVerifying } from "@/lib/bank-verification";
import { money, nameCharges } from "@/lib/charges";
import { getTenantCompany } from "@/lib/company-status";
import { getRefundLabels } from "@/lib/payment-history";
import { prisma } from "@/lib/prisma";
import { isOverdue } from "@/lib/time-zone";
import { createRentCheckout } from "../actions";

export default async function TenantPayments() {
  const session = await auth();
  if (session?.user.role !== "TENANT") return null;

  const verifyLinks = await refreshVerifying({ lease: { tenant: { userId: session.user.id } } });
  const [payments, company] = await Promise.all([
    prisma.payment.findMany({
      where: { lease: { tenant: { userId: session.user.id } } },
      include: { lease: { select: { unit: { select: { property: { select: { state: true, zip: true } } } } } } },
      orderBy: { dueDate: "desc" },
    }),
    getTenantCompany(session.user.id),
  ]);
  const [names, refunds] = await Promise.all([nameCharges(payments), getRefundLabels(payments)]);
  const now = new Date();

  return (
    <main className="page-narrow">
      <PageHeader
        title="Payments"
        description={
          company && !company.onlinePayments
            ? `Your rent, other charges and payment history. ${company.name} doesn't take rent online, so please pay your property manager directly.`
            : "Your rent, other charges and payment history."
        }
      />

      {payments.some((p) => p.status === "PROCESSING") && (
        <p className="text-sm text-muted">
          Bank payments usually take about 4 business days to clear. Until then they show as Processing, and you don&apos;t need to pay again.
        </p>
      )}

      {payments.some((p) => p.status === "VERIFYING") && (
        <section className="card space-y-1">
          <h2 className="section-title">Verify your bank account to finish paying</h2>
          <p className="text-sm text-muted">
            Nothing has been paid yet. Stripe sends a small deposit to your bank account, usually within 1 to 2 business days.
            When you see it, choose Verify bank account and enter what your bank shows. You have 10 days.
          </p>
          {company?.canPayOnline && (
            <p className="text-sm text-muted">You can also pay by card instead. Then don&apos;t verify the bank account: a second payment would be refunded.</p>
          )}
        </section>
      )}

      {payments.length === 0 ? (
        <div className="empty">
          <span className="grid size-10 place-items-center rounded-full bg-brand-soft text-brand">
            <CreditCardIcon className="size-5" />
          </span>
          <p className="font-medium text-foreground">No charges yet</p>
          <p>Charges appear here once your lease starts.</p>
        </div>
      ) : (
        <div className="table-wrap table-cards">
          <table className="table">
            <thead>
              <tr>
                <th>For</th>
                <th>Amount</th>
                <th>Due</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => {
                const unpaid = p.status !== "PAID" && p.status !== "PROCESSING";
                const verifying = p.status === "VERIFYING";
                const verifyLink = verifyLinks.get(p.id);
                const status = !unpaid || p.status === "FAILED" ? p.status : isOverdue(p.dueDate, p.lease.unit.property, now) ? "OVERDUE" : "DUE";
                return (
                  <tr key={p.id}>
                    <td className="font-medium break-words">{names.get(p.id)}</td>
                    <td data-label="Amount" className="tabular-nums">{money(Number(p.amount))}</td>
                    <td data-label="Due" className="text-muted">{p.dueDate.toLocaleDateString("en-US", { timeZone: "UTC" })}</td>
                    <td data-label="Status">
                      <StatusBadge {...(refunds.get(p.id) ?? { status })} />
                      {verifying && <span className="mt-1 block text-xs text-muted">Bank account not verified yet</span>}
                    </td>
                    <td className="text-right">
                      <div className="flex flex-wrap gap-2 sm:justify-end">
                        {verifying && verifyLink && (
                          <a href={verifyLink} target="_blank" rel="noreferrer" className="btn btn-primary btn-sm">
                            Verify bank account
                          </a>
                        )}
                        {unpaid && company?.canPayOnline && (
                          <form action={createRentCheckout.bind(null, p.id)}>
                            <button className={`btn btn-sm ${verifying ? "btn-secondary" : "btn-primary"}`}>
                              {verifying ? "Pay by card instead" : p.periodMonth ? "Pay rent" : "Pay"}
                            </button>
                          </form>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
