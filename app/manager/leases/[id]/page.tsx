import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { requireManagerFilters } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { endLease, markPaymentPaid } from "../actions";
import { MarkPaidForm } from "./mark-paid-form";

export default async function LeasePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const mine = await requireManagerFilters();
  const { id } = await params;

  const lease = await prisma.lease.findUnique({
    where: { ...mine.lease, id },
    include: {
      tenant: { include: { user: { select: { name: true, email: true } } } },
      unit: { include: { property: true } },
      payments: { orderBy: { periodMonth: "desc" } },
    },
  });
  if (!lease) notFound();

  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" });
  const month = (d: Date) =>
    d.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const now = new Date();

  const facts: { label: string; value: React.ReactNode }[] = [
    {
      label: "Tenant",
      value: (
        <>
          <Link href={`/manager/tenants/${lease.tenantId}`} className="link">
            {lease.tenant.user.name}
          </Link>
          <span className="block truncate text-xs font-normal text-muted">{lease.tenant.user.email}</span>
        </>
      ),
    },
    { label: "Term", value: `${fmt(lease.startDate)} – ${fmt(lease.endDate)}` },
    {
      label: "Rent",
      value: (
        <>
          ${Number(lease.rentAmount).toLocaleString()}/mo
          <span className="block text-xs font-normal text-muted">Due on day {lease.dueDay}</span>
        </>
      ),
    },
    { label: "Security deposit", value: `$${Number(lease.securityDeposit).toLocaleString()}` },
  ];

  return (
    <main className="page">
      <PageHeader
        title={`${lease.unit.property.name}, Unit ${lease.unit.unitNumber}`}
        badge={<StatusBadge status={lease.status} />}
        back={{ href: "/manager/leases", label: "All leases" }}
      />

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {facts.map((f) => (
          <div key={f.label} className="card min-w-0 space-y-1 p-5 sm:p-5">
            <div className="text-xs font-medium tracking-wide text-muted uppercase">{f.label}</div>
            <div className="font-semibold">{f.value}</div>
          </div>
        ))}
      </section>

      <section className="space-y-4">
        <h2 className="section-title">Rent charges</h2>
        {lease.payments.length === 0 ? (
          <div className="empty py-10">No charges yet.</div>
        ) : (
          <div className="table-wrap table-cards">
            <table className="table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Amount</th>
                  <th>Due</th>
                  <th>Status</th>
                  <th>Record a payment</th>
                </tr>
              </thead>
              <tbody>
                {lease.payments.map((p) => {
                  const unpaid = p.status === "PENDING" || p.status === "FAILED";
                  const overdue = unpaid && p.dueDate < now;
                  return (
                    <tr key={p.id}>
                      <td className="font-medium">{month(p.periodMonth)}</td>
                      <td data-label="Amount" className="tabular-nums">${Number(p.amount).toLocaleString()}</td>
                      <td data-label="Due" className="text-muted">{fmt(p.dueDate)}</td>
                      <td data-label="Status">
                        {p.status === "PAID" ? (
                          <StatusBadge status="PAID" label={`Paid${p.method ? ` (${p.method})` : ""}`} />
                        ) : p.status === "PROCESSING" ? (
                          <StatusBadge status="PROCESSING" />
                        ) : (
                          <StatusBadge status={overdue ? "OVERDUE" : "DUE"} />
                        )}
                      </td>
                      <td>{unpaid && <MarkPaidForm action={markPaymentPaid.bind(null, p.id)} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {lease.status === "ACTIVE" && (
        <section className="card-danger max-w-2xl space-y-3">
          <h2 className="section-title text-danger">End lease</h2>
          <p className="text-sm text-muted">
            Marks the lease ended and the unit vacant. Future unpaid charges are
            removed. Past charges stay on record.
          </p>
          <ActionButton
            action={endLease.bind(null, lease.id)}
            label="End lease"
            variant="danger"
            confirmMessage="End this lease and mark the unit vacant?"
          />
        </section>
      )}
    </main>
  );
}
