import Link from "next/link";
import { ActionButton } from "@/components/action-button";
import { PlusIcon, UsersIcon } from "@/components/icons";
import { LockedLink } from "@/components/locked";
import { PageHeader } from "@/components/page-header";
import { PhoneNumber } from "@/components/phone-number";
import { Badge, StatusBadge } from "@/components/status-badge";
import { requireManagerFilters } from "@/lib/authz";
import { isReadOnly } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { getContacts } from "@/lib/tenant-contact";
import { sendTenantInvitation } from "./actions";

export default async function TenantsPage() {
  const mine = await requireManagerFilters();
  const readOnly = await isReadOnly(mine.companyId);

  const found = await prisma.tenant.findMany({
    where: mine.tenant,
    include: {
      leases: {
        where: { ...mine.lease, status: "ACTIVE" },
        include: { unit: { include: { property: { select: { name: true } } } } },
      },
    },
  });
  const contacts = await getContacts(found.map((t) => t.id));
  const tenants = found
    .map((t) => ({ ...t, contact: contacts.get(t.id)! }))
    .sort((a, b) => a.contact.name.localeCompare(b.contact.name));
  const expired = tenants.filter((t) => t.contact.status === "INVITE_EXPIRED").map((t) => t.id);
  const canInvite = new Set((await prisma.tenant.findMany({ where: { AND: [mine.editableTenant, { id: { in: expired } }] }, select: { id: true } })).map((t) => t.id));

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
          <p>Invite a tenant by email, then give them a lease.</p>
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
                const { name, subtitle, greyName, status } = t.contact;
                return (
                  <tr key={t.id}>
                    <td>
                      <Link href={`/manager/tenants/${t.id}`} className="group flex items-center gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand">
                          {name
                            .split(/\s+/)
                            .map((s) => s[0])
                            .slice(0, 2)
                            .join("")
                            .toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className={`block font-medium break-words group-hover:text-brand ${greyName ? "text-muted" : ""}`}>{name}</span>
                          {subtitle && <span className="block truncate text-xs text-muted">{subtitle}</span>}
                        </span>
                      </Link>
                      {status !== "JOINED" && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 pl-12">
                          <StatusBadge status={status} />
                          {canInvite.has(t.id) && !readOnly && <ActionButton action={sendTenantInvitation.bind(null, t.id)} label="Resend" size="sm" />}
                        </div>
                      )}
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
