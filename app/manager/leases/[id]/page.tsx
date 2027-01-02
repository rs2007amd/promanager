import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { LockedForm } from "@/components/locked";
import { LocalTime } from "@/components/local-time";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { requireManagerFilters } from "@/lib/authz";
import { refreshVerifying } from "@/lib/bank-verification";
import { getChargeHistory, methodLabel, money, nameCharges } from "@/lib/charges";
import { getPaymentHistory, getRefundLabels } from "@/lib/payment-history";
import { isReadOnly } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { getContact } from "@/lib/tenant-contact";
import { isOverdue } from "@/lib/time-zone";
import { addCharge, cancelCharge, endLease, markPaymentPaid } from "../actions";
import { AddChargeForm } from "./add-charge-form";
import { MarkPaidForm } from "./mark-paid-form";

export default async function LeasePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const mine = await requireManagerFilters();
  const { id } = await params;

  await refreshVerifying({ AND: [mine.payment, { leaseId: id }] });
  const lease = await prisma.lease.findUnique({
    where: { ...mine.lease, id },
    include: {
      unit: { include: { property: true } },
      payments: { orderBy: { dueDate: "desc" } },
    },
  });
  if (!lease) notFound();

  const tenant = await getContact(lease.tenantId);
  const [names, readOnly, charges, refunds] = await Promise.all([
    nameCharges(lease.payments),
    isReadOnly(mine.companyId),
    getChargeHistory(lease.id),
    getRefundLabels(lease.payments),
  ]);
  const payments = await getPaymentHistory(lease.id, tenant.name, lease.payments, names);
  const history = [...charges, ...payments].sort((x, y) => y.at.getTime() - x.at.getTime());

  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" });
  const now = new Date();
  const canEmail = !!tenant.email;

  const facts: { label: string; value: React.ReactNode }[] = [
    {
      label: "Tenant",
      value: (
        <>
          <Link href={`/manager/tenants/${lease.tenantId}`} className={tenant.greyName ? "text-muted hover:text-brand" : "link"}>
            {tenant.name}
          </Link>
          {tenant.subtitle && <span className="block truncate text-xs font-normal text-muted">{tenant.subtitle}</span>}
          {tenant.status !== "JOINED" && <span className="mt-1 block"><StatusBadge status={tenant.status} /></span>}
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
        <h2 className="section-title">Charges</h2>
        {lease.payments.length === 0 ? (
          <div className="empty py-10">No charges yet.</div>
        ) : (
          <div className="table-wrap table-cards">
            <table className="table">
              <thead>
                <tr>
                  <th>For</th>
                  <th>Amount</th>
                  <th>Due</th>
                  <th>Status</th>
                  <th>Record a payment</th>
                </tr>
              </thead>
              <tbody>
                {lease.payments.map((p) => {
                  const unpaid = p.status === "PENDING" || p.status === "FAILED" || p.status === "VERIFYING";
                  const overdue = unpaid && isOverdue(p.dueDate, lease.unit.property, now);
                  return (
                    <tr key={p.id}>
                      <td className="font-medium break-words">{names.get(p.id)}</td>
                      <td data-label="Amount" className="tabular-nums">{money(Number(p.amount))}</td>
                      <td data-label="Due" className="text-muted">{fmt(p.dueDate)}</td>
                      <td data-label="Status">
                        {refunds.has(p.id) ? (
                          <StatusBadge {...refunds.get(p.id)!} />
                        ) : p.status === "PAID" ? (
                          <StatusBadge status="PAID" label={`Paid${p.method ? ` (${methodLabel(p.method)})` : ""}`} />
                        ) : p.status === "PROCESSING" ? (
                          <StatusBadge status="PROCESSING" />
                        ) : (
                          <StatusBadge status={overdue ? "OVERDUE" : "DUE"} />
                        )}
                        {p.status === "VERIFYING" && <span className="mt-1 block text-xs text-muted">Tenant still has to verify their bank account</span>}
                      </td>
                      <td>
                        {unpaid && (
                          <div className="flex flex-wrap items-start gap-2">
                            <MarkPaidForm action={markPaymentPaid.bind(null, p.id)} />
                            {!p.periodMonth && p.status !== "VERIFYING" && (
                              <ActionButton
                                action={cancelCharge.bind(null, p.id)}
                                label="Cancel charge"
                                size="sm"
                                confirmMessage={`Cancel the charge "${names.get(p.id)}" (${money(Number(p.amount))})? ${canEmail ? "The tenant gets an email." : "We can't email this tenant, so please tell them."} This can't be undone.`}
                              />
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card max-w-2xl space-y-4">
        <div className="space-y-1">
          <h2 className="section-title">Add a charge</h2>
          <p className="text-sm text-muted">For something other than the monthly rent. {tenant.hasLogin ? "The tenant gets an email, sees it with their rent and pays it the same way." : canEmail ? "The tenant gets an email, and can see it here once they accept the invitation." : "We can't email this tenant, so please tell them about it."}</p>
        </div>
        <LockedForm locked={readOnly}>
          <AddChargeForm action={addCharge.bind(null, lease.id)} />
        </LockedForm>
      </section>

      {history.length > 0 && (
        <section className="space-y-4">
          <h2 className="section-title">History</h2>
          <ul className="space-y-2">
            {history.map((h) => (
              <li key={h.key} className="card space-y-1 p-4 text-sm sm:p-4">
                <p className="break-words">
                  <span className="font-medium">{h.who}</span> {h.what}
                </p>
                {h.warning && <p className="text-danger">{h.warning}</p>}
                <p className="text-xs text-muted"><LocalTime date={h.at} /></p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {lease.status === "ACTIVE" && (
        <section className="card-danger max-w-2xl space-y-3">
          <h2 className="section-title text-danger">End lease</h2>
          <p className="text-sm text-muted">
            Marks the lease ended and the unit vacant. Unpaid rent for future months is
            removed. Past rent and one-off charges stay on record.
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
