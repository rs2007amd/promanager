import Link from "next/link";
import { AlertIcon } from "@/components/icons";
import { LOCKED } from "@/components/locked";
import { PageHeader } from "@/components/page-header";
import { requireManagerFilters } from "@/lib/authz";
import { activeUnits, isReadOnly } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { getContacts, type TenantStatus } from "@/lib/tenant-contact";
import { createLease } from "../actions";
import { LeaseForm } from "../lease-form";

const notes: Partial<Record<TenantStatus, string>> = {
  INVITED: "invited",
  INVITE_EXPIRED: "invitation expired",
  INVITE_CANCELLED: "invitation cancelled",
  NO_LOGIN: "no login",
};

export default async function NewLeasePage({ searchParams }: { searchParams: Promise<{ tenant?: string | string[] }> }) {
  const { tenant: chosen } = await searchParams;
  const mine = await requireManagerFilters();

  const readOnly = await isReadOnly(mine.companyId);
  const active = await activeUnits(mine.companyId);
  const [tenants, units] = await Promise.all([
    // Only tenants who don't already have an active lease
    prisma.tenant.findMany({
      where: { AND: [mine.tenant, { leases: { none: { status: "ACTIVE" } } }] },
      select: { id: true },
    }),
    prisma.unit.findMany({
      where: { ...mine.unit, ...active, status: "VACANT" },
      orderBy: [{ property: { name: "asc" } }, { unitNumber: "asc" }],
      include: { property: { select: { name: true } } },
    }),
  ]);

  const contacts = await getContacts(tenants.map((t) => t.id));
  const choices = [...contacts]
    .map(([value, { name, email, status }]) => ({
      value,
      label: [name, email && email !== name && `(${email})`, notes[status] && `(${notes[status]})`].filter(Boolean).join(" "),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  // They come back here after adding a tenant
  const added = typeof chosen === "string" ? contacts.get(chosen) : undefined;

  const missing =
    tenants.length === 0
      ? { text: "There are no tenants without an active lease.", href: "/manager/tenants/new?next=lease", link: "Invite a tenant" }
      : units.length === 0
        ? { text: "There are no vacant units.", href: "/manager/properties", link: "Add a unit" }
        : null;

  return (
    <main className="page-narrow">
      <PageHeader
        title="New lease"
        description="Creating a lease marks the unit occupied and adds the first rent charge. If the due day has already passed this month, the charge will show as overdue."
        back={{ href: "/manager/leases", label: "All leases" }}
      />

      {readOnly ? (
        <div className="empty">
          <p>{LOCKED}</p>
        </div>
      ) : missing ? (
        <div className="empty">
          <span className="grid size-10 place-items-center rounded-full bg-warning-soft text-warning">
            <AlertIcon className="size-5" />
          </span>
          <p className="font-medium text-foreground">{missing.text}</p>
          <Link href={missing.href} className="btn btn-primary btn-sm">
            {missing.link} first
          </Link>
        </div>
      ) : (
        <div className="card space-y-5">
          {added && (
            <p role="status" className="alert alert-success">
              {added.status === "INVITED" ? `Invitation sent to ${added.email}. You can add their lease now.` : `${added.name} was added. You can add their lease now.`}
            </p>
          )}
          <LeaseForm
            userId={mine.userId}
            action={createLease}
            tenants={choices}
            tenantId={added && (chosen as string)}
            units={units.map((u) => ({
              value: u.id,
              label: `${u.property.name}, ${u.unitNumber} ($${Number(u.monthlyRent).toLocaleString()}/mo)`,
            }))}
          />
        </div>
      )}
    </main>
  );
}
