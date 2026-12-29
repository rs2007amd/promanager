import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { DeleteButton } from "@/components/delete-button";
import { ArrowRightIcon } from "@/components/icons";
import { LockedForm } from "@/components/locked";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { requireManagerFilters } from "@/lib/authz";
import { isReadOnly } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { deleteTenant, resetTenantPassword, updateTenant } from "../actions";
import { TenantForm } from "../tenant-form";

export default async function TenantPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const mine = await requireManagerFilters();
  const { id } = await params;

  const tenant = await prisma.tenant.findUnique({
    where: { ...mine.tenant, id },
    include: {
      user: { select: { name: true, email: true } },
      leases: {
        where: mine.lease,
        orderBy: { startDate: "desc" },
        include: { unit: { include: { property: { select: { name: true } } } } },
      },
    },
  });
  if (!tenant) notFound();
  // Not while they lease at a property this manager doesn't have
  const readOnly = await isReadOnly(mine.companyId);
  const canEdit = (await prisma.tenant.count({ where: { ...mine.editableTenant, id } })) > 0;

  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" });

  return (
    <main className="page">
      <PageHeader
        title={tenant.user.name}
        description={tenant.user.email}
        back={{ href: "/manager/tenants", label: "All tenants" }}
      />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-5">
        <div className="space-y-8 lg:col-span-3">
          <section className="card space-y-4">
            <h2 className="section-title">Details</h2>
            {canEdit ? (
              <LockedForm locked={readOnly}>
                <TenantForm
                  action={updateTenant.bind(null, tenant.id)}
                  submitLabel="Save changes"
                  defaults={{
                    name: tenant.user.name,
                    email: tenant.user.email,
                    phone: tenant.phone ?? "",
                  }}
                />
              </LockedForm>
            ) : (
              <p className="text-sm text-muted">
                This tenant now leases at a property you don&rsquo;t manage, so you can&rsquo;t change their details or
                login. The leases below stay on record.
              </p>
            )}
          </section>

          <section className="space-y-4">
            <h2 className="section-title">Leases</h2>
            {tenant.leases.length === 0 ? (
              <div className="empty py-10">No leases yet.</div>
            ) : (
              <ul className="space-y-2">
                {tenant.leases.map((l) => (
                  <li key={l.id}>
                    <Link
                      href={`/manager/leases/${l.id}`}
                      className="card group flex items-center justify-between gap-4 p-4 transition hover:border-brand/40 sm:p-4"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-medium group-hover:text-brand">
                            {l.unit.property.name}, {l.unit.unitNumber}
                          </span>
                          <StatusBadge status={l.status} />
                        </div>
                        <p className="text-sm text-muted">
                          {fmt(l.startDate)} – {fmt(l.endDate)}
                        </p>
                      </div>
                      <ArrowRightIcon className="size-4 shrink-0 text-muted group-hover:text-brand" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {canEdit && (
          <aside className="space-y-8 lg:col-span-2">
            <section className="card space-y-3">
              <h2 className="section-title">Login</h2>
              <p className="text-sm text-muted">
                Tenants can change their password themselves, or use &ldquo;Forgot password?&rdquo; when signing in. If
                they can&rsquo;t, reset it here and share the new temporary password.
              </p>
              <ActionButton
                action={resetTenantPassword.bind(null, tenant.id)}
                label="Reset password"
                confirmMessage="Reset this tenant's password? Their current password will stop working and they are signed out on every device."
              />
            </section>

            <section className="card-danger space-y-3">
              <h2 className="section-title text-danger">Danger zone</h2>
              <p className="text-sm text-muted">Deletes the tenant and their login. This cannot be undone.</p>
              <DeleteButton
                action={deleteTenant.bind(null, tenant.id)}
                label="Delete tenant"
                confirmMessage="Delete this tenant and their login? This cannot be undone."
              />
            </section>
          </aside>
        )}
      </div>
    </main>
  );
}
