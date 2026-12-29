import Link from "next/link";
import { BuildingIcon, PlusIcon } from "@/components/icons";
import { LockedLink } from "@/components/locked";
import { PageHeader } from "@/components/page-header";
import { requireManagerFilters } from "@/lib/authz";
import { activeUnits, isReadOnly } from "@/lib/plans";
import { prisma } from "@/lib/prisma";

export default async function PropertiesPage() {
  const mine = await requireManagerFilters();
  const readOnly = await isReadOnly(mine.companyId);

  const properties = await prisma.property.findMany({
    where: mine.property,
    orderBy: { name: "asc" },
    include: { units: { where: await activeUnits(mine.companyId), select: { status: true } } },
  });

  return (
    <main className="page">
      <PageHeader
        title="Properties"
        description={`${properties.length} ${properties.length === 1 ? "property" : "properties"} in your portfolio`}
        actions={
          <LockedLink locked={readOnly} href="/manager/properties/new" className="btn btn-primary">
            <PlusIcon /> Add property
          </LockedLink>
        }
      />

      {properties.length === 0 ? (
        <div className="empty">
          <span className="grid size-10 place-items-center rounded-full bg-brand-soft text-brand">
            <BuildingIcon className="size-5" />
          </span>
          <p className="font-medium text-foreground">No properties yet</p>
          <p>
            {mine.limited
              ? "You haven't been given any properties. Ask an admin for access, or add one yourself."
              : "Add your first property to start tracking units and leases."}
          </p>
          <LockedLink locked={readOnly} href="/manager/properties/new" className="btn btn-primary btn-sm mt-1">
            <PlusIcon className="size-3.5" /> Add property
          </LockedLink>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {properties.map((p) => {
            const occupied = p.units.filter((u) => u.status === "OCCUPIED").length;
            const pct = p.units.length ? Math.round((occupied / p.units.length) * 100) : 0;
            return (
              <Link
                key={p.id}
                href={`/manager/properties/${p.id}`}
                className="card group flex flex-col gap-4 transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-md"
              >
                <div className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
                    <BuildingIcon className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate font-semibold group-hover:text-brand">{p.name}</h2>
                    <p className="truncate text-sm text-muted">
                      {p.address}, {p.city}, {p.state} {p.zip}
                    </p>
                  </div>
                </div>
                <div className="mt-auto space-y-2">
                  <div className="flex items-center justify-between text-xs text-muted">
                    <span className="rounded-md bg-surface-muted px-2 py-0.5 font-medium">{p.propertyType}</span>
                    <span className="tabular-nums">
                      {occupied}/{p.units.length} units occupied
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
                    <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
