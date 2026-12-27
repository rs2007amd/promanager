import { auth } from "@/auth";
import { CreditCardIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { prisma } from "@/lib/prisma";
import { createRentCheckout } from "../actions";

export default async function TenantPayments() {
  const session = await auth();
  if (!session) return null;

  const [payments, account] = await Promise.all([
    prisma.payment.findMany({
      where: { lease: { tenant: { userId: session.user.id } } },
      orderBy: { periodMonth: "desc" },
    }),
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { company: { select: { name: true, onlinePayments: true } } },
    }),
  ]);
  const company = account?.company;
  const now = new Date();

  return (
    <main className="page-narrow">
      <PageHeader
        title="Rent payments"
        description={
          company && !company.onlinePayments
            ? `Your rent charges and payment history. ${company.name} doesn't take rent online, so please pay your property manager directly.`
            : "Your rent charges and payment history."
        }
      />

      {payments.length === 0 ? (
        <div className="empty">
          <span className="grid size-10 place-items-center rounded-full bg-brand-soft text-brand">
            <CreditCardIcon className="size-5" />
          </span>
          <p className="font-medium text-foreground">No rent charges yet</p>
          <p>Charges appear here once your lease starts.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Month</th>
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
                const unpaid = p.status !== "PAID";
                const status = !unpaid ? "PAID" : p.status === "FAILED" ? "FAILED" : p.dueDate < now ? "OVERDUE" : "DUE";
                return (
                  <tr key={p.id}>
                    <td className="font-medium">
                      {p.periodMonth.toLocaleString("en-US", {
                        month: "long",
                        year: "numeric",
                        timeZone: "UTC",
                      })}
                    </td>
                    <td className="tabular-nums">${Number(p.amount).toLocaleString()}</td>
                    <td className="text-muted">{p.dueDate.toLocaleDateString("en-US", { timeZone: "UTC" })}</td>
                    <td>
                      <StatusBadge status={status} />
                    </td>
                    <td className="text-right">
                      {unpaid && company?.onlinePayments && (
                        <form action={createRentCheckout.bind(null, p.id)}>
                          <button className="btn btn-primary btn-sm">Pay rent</button>
                        </form>
                      )}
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
