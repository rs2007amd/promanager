import Link from "next/link";
import { PlusIcon, UsersIcon } from "@/components/icons";
import { LockedLink } from "@/components/locked";
import { PageHeader } from "@/components/page-header";
import { PhoneNumber } from "@/components/phone-number";
import { Badge } from "@/components/status-badge";
import { requireManagerFilters } from "@/lib/authz";
import { isReadOnly } from "@/lib/plans";
import { prisma } from "@/lib/prisma";

export default async function TenantsPage() {
  const mine = await requireManagerFilters();
  const readOnly = await isReadOnly(mine.companyId);

  const tenants = await prisma.tenant.findMany({
    where: mine.tenant,
    orderBy: { user: { name: "asc" } },
    include: {
      user: { select: { name: true, email: true } },
      leases: {
        where: { ...mine.lease, status: "ACTIVE" },
        include: { unit: { include: { property: { select: { name: true } } } } },
      },
    },
  });

  return (
    <main className="page">
      <PageHeader
        title="Tenants"
        description={`${tenants.length} ${tenants.length === 1 ? "tenant" : "tenants"}`}
        actions={
          <LockedLink locked={readOnly} href="/manager/tenants/new" className="btn btn-primary">
            <PlusIcon /> Add tenant
          </LockedLink>
        }
      />

      {tenants.length === 0 ? (
        <div className="empty">
          <span className="grid size-10 place-items-center rounded-full bg-brand-soft text-brand">
            <UsersIcon className="size-5" />
          </span>
          <p className="font-medium text-foreground">No tenants yet</p>
          <p>Add a tenant to create their login and assign a lease.</p>
        </div>
      ) : (
        <div className="table-wrap table-cards">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Phone</th>
                <th>Current unit</th>
              </tr>
            </thead>
            <tbody>
              {tenants.map((t) => {
                const lease = t.leases[0];
                return (
                  <tr key={t.id}>
                    <td>
                      <Link href={`/manager/tenants/${t.id}`} className="group flex items-center gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand">
                          {t.user.name
                            .split(/\s+/)
                            .map((s) => s[0])
                            .slice(0, 2)
                            .join("")
                            .toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className="block font-medium group-hover:text-brand">{t.user.name}</span>
                          <span className="block truncate text-xs text-muted">{t.user.email}</span>
                        </span>
                      </Link>
                    </td>
                    <td data-label="Phone" className="text-muted">{t.phone ? <PhoneNumber value={t.phone} flag /> : "—"}</td>
                    <td data-label="Current unit">
                      {lease ? (
                        `${lease.unit.property.name}, ${lease.unit.unitNumber}`
                      ) : (
                        <Badge>{mine.limited ? "None at your properties" : "No active lease"}</Badge>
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
