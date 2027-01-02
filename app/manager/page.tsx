import Link from "next/link";
import { AlertIcon, ArrowRightIcon, BuildingIcon, DoorOpenIcon, HomeIcon } from "@/components/icons";
import { LockedLink } from "@/components/locked";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { requireManager, requireManagerFilters } from "@/lib/authz";
import { getDashboardStats } from "@/lib/dashboard";
import { money, nameCharges } from "@/lib/charges";
import { isReadOnly } from "@/lib/plans";
import { getContacts } from "@/lib/tenant-contact";

export default async function ManagerDashboard() {
  const session = await requireManager();
  const mine = await requireManagerFilters();
  const [stats, readOnly] = await Promise.all([getDashboardStats(mine), isReadOnly(mine.companyId)]);
  const [names, contacts] = await Promise.all([nameCharges(stats.overduePayments), getContacts(stats.overduePayments.map((p) => p.lease.tenantId))]);
  const totalUnits = stats.occupiedUnits + stats.vacantUnits;
  const occupancy = totalUnits ? Math.round((stats.occupiedUnits / totalUnits) * 100) : 0;
  const firstName = session.user.name?.split(" ")[0];

  return (
    <main className="page">
      <PageHeader
        title={firstName ? `Good to see you, ${firstName}` : "Dashboard"}
        description="Here's how your portfolio is doing today."
        actions={
          <LockedLink locked={readOnly} href="/manager/leases/new" className="btn btn-primary">
            New lease
          </LockedLink>
        }
      />

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Properties" value={stats.totalProperties} icon={<BuildingIcon className="size-5" />} />
        <Stat
          label="Occupied units"
          value={stats.occupiedUnits}
          icon={<HomeIcon className="size-5" />}
          footer={
            <div className="space-y-1.5">
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
                <div className="h-full rounded-full bg-brand" style={{ width: `${occupancy}%` }} />
              </div>
              <span>{occupancy}% occupancy</span>
            </div>
          }
        />
        <Stat label="Vacant units" value={stats.vacantUnits} icon={<DoorOpenIcon className="size-5" />} />
        <Stat
          label="Overdue rent"
          value={`$${stats.overdueTotal.toLocaleString()}`}
          icon={<AlertIcon className="size-5" />}
          tone={stats.overdueCount > 0 ? "danger" : "default"}
          footer={`${stats.overdueCount} unpaid ${stats.overdueCount === 1 ? "charge" : "charges"}`}
        />
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="section-title">Overdue payments</h2>
          <Link href="/manager/leases" className="inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline">
            All leases <ArrowRightIcon className="size-3.5" />
          </Link>
        </div>
        {stats.overduePayments.length === 0 ? (
          <div className="empty">
            <span className="grid size-10 place-items-center rounded-full bg-success-soft text-success">
              <HomeIcon className="size-5" />
            </span>
            <p className="font-medium text-foreground">Nothing overdue</p>
            <p>Every tenant is paid up. Nice work.</p>
          </div>
        ) : (
          <div className="table-wrap table-cards">
            <table className="table">
              <thead>
                <tr>
                  <th>Tenant</th>
                  <th>Property / Unit</th>
                  <th>For</th>
                  <th>Amount</th>
                  <th>Due</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {stats.overduePayments.map((p) => (
                  <tr key={p.id}>
                    <td className="font-medium">{contacts.get(p.lease.tenantId)?.name}</td>
                    <td data-label="Property / Unit" className="text-muted">
                      {p.lease.unit.property.name}, {p.lease.unit.unitNumber}
                    </td>
                    <td data-label="For" className="break-words">
                      {names.get(p.id)}
                    </td>
                    <td data-label="Amount" className="font-medium tabular-nums">{money(Number(p.amount))}</td>
                    <td data-label="Due" className="text-muted">{p.dueDate.toLocaleDateString("en-US", { timeZone: "UTC" })}</td>
                    <td data-label="Status">
                      <StatusBadge status="OVERDUE" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

function Stat({
  label,
  value,
  icon,
  footer,
  tone = "default",
}: {
  label: string;
  value: string | number;
  icon: React.ReactNode;
  footer?: React.ReactNode;
  tone?: "default" | "danger";
}) {
  return (
    <div className="card flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="text-sm font-medium text-muted">{label}</div>
        <span
          className={`grid size-9 place-items-center rounded-xl ${
            tone === "danger" ? "bg-danger-soft text-danger" : "bg-brand-soft text-brand"
          }`}
        >
          {icon}
        </span>
      </div>
      <div className={`text-3xl font-semibold tracking-tight tabular-nums ${tone === "danger" ? "text-danger" : ""}`}>
        {value}
      </div>
      {footer && <div className="text-xs text-muted">{footer}</div>}
    </div>
  );
}
