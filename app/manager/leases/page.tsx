import Link from "next/link";
import { FileTextIcon, PlusIcon } from "@/components/icons";
import { LockedLink } from "@/components/locked";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { requireManagerFilters } from "@/lib/authz";
import { isReadOnly } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { getContacts } from "@/lib/tenant-contact";

export default async function LeasesPage() {
  const mine = await requireManagerFilters();
  const readOnly = await isReadOnly(mine.companyId);

  const leases = await prisma.lease.findMany({
    where: mine.lease,
    orderBy: [{ status: "asc" }, { startDate: "desc" }],
    include: {
      unit: { include: { property: { select: { name: true } } } },
    },
  });

  const contacts = await getContacts(leases.map((l) => l.tenantId));

  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" });

  return (
    <main className="page">
      <PageHeader
        title="Leases"
        description={`${leases.filter((l) => l.status === "ACTIVE").length} active of ${leases.length}`}
        actions={
          <LockedLink locked={readOnly} href="/manager/leases/new" className="btn btn-primary">
            <PlusIcon /> New lease
          </LockedLink>
        }
      />

      {leases.length === 0 ? (
        <div className="empty">
          <span className="grid size-10 place-items-center rounded-full bg-brand-soft text-brand">
            <FileTextIcon className="size-5" />
          </span>
          <p className="font-medium text-foreground">No leases yet</p>
          <p>Create a lease to link a tenant to a vacant unit.</p>
        </div>
      ) : (
        <div className="table-wrap table-cards">
          <table className="table">
            <thead>
              <tr>
                <th>Tenant</th>
                <th>Property / Unit</th>
                <th>Term</th>
                <th>Rent</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {leases.map((l) => (
                <tr key={l.id}>
                  <td className="font-medium break-words">{contacts.get(l.tenantId)?.name}</td>
                  <td data-label="Property / Unit" className="text-muted">
                    {l.unit.property.name}, {l.unit.unitNumber}
                  </td>
                  <td data-label="Term" className="whitespace-nowrap text-muted">
                    {fmt(l.startDate)} – {fmt(l.endDate)}
                  </td>
                  <td data-label="Rent" className="font-medium tabular-nums">${Number(l.rentAmount).toLocaleString()}</td>
                  <td data-label="Status">
                    <StatusBadge status={l.status} />
                  </td>
                  <td className="text-right">
                    <Link href={`/manager/leases/${l.id}`} className="btn btn-secondary btn-sm">
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
