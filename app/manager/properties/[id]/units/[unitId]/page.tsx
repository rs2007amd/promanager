import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { DeleteButton } from "@/components/delete-button";
import { LockedForm } from "@/components/locked";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { requireManagerFilters } from "@/lib/authz";
import { getArchivedUnits, getLimits } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { archive, deleteUnit, restoreUnit, updateUnit } from "../../../actions";
import { UnitForm } from "../../../unit-form";

export default async function EditUnitPage({
  params,
}: {
  params: Promise<{ id: string; unitId: string }>;
}) {
  const mine = await requireManagerFilters();
  const { id, unitId } = await params;

  const unit = await prisma.unit.findFirst({
    where: { ...mine.unit, id: unitId, propertyId: id },
    include: { property: { select: { name: true } } },
  });
  if (!unit) notFound();
  const archived = (await getArchivedUnits(mine.companyId)).has(unit.id);
  const { readOnly, unitsFull } = await getLimits(mine.companyId);
  const noRestore = archived && (readOnly || unitsFull);

  return (
    <main className="page-narrow">
      <PageHeader
        title={`Unit ${unit.unitNumber}`}
        badge={<StatusBadge status={unit.status} />}
        description={unit.property.name}
        back={{ href: `/manager/properties/${id}`, label: `Back to ${unit.property.name}` }}
      />

      <section className="card">
        <LockedForm locked={readOnly}>
          <UnitForm
            action={updateUnit.bind(null, unit.id)}
            submitLabel="Save changes"
            defaults={{
              unitNumber: unit.unitNumber,
              bedrooms: String(unit.bedrooms),
              bathrooms: String(Number(unit.bathrooms)),
              monthlyRent: String(Number(unit.monthlyRent)),
            }}
          />
        </LockedForm>
      </section>

      <section className="card space-y-3">
        <h2 className="section-title">{archived ? "This unit is archived" : "Archive this unit"}</h2>
        <p className="text-sm text-muted">
          {archived
            ? "It isn't listed, can't be leased and doesn't count for your plan. Its history is kept."
            : "For a unit you no longer manage. Its leases and maintenance history are kept, but it isn't listed, can't be leased and doesn't count for your plan. You can restore it later."}
          {noRestore && " You can't restore it right now, because your plan has no room for more units."}
        </p>
        <fieldset disabled={noRestore}>
          <ActionButton
            action={(archived ? restoreUnit : archive).bind(null, id, unit.id)}
            label={archived ? "Restore unit" : "Archive unit"}
          />
        </fieldset>
      </section>

      <section className="card-danger space-y-3">
        <h2 className="section-title text-danger">Danger zone</h2>
        <p className="text-sm text-muted">Deleting a unit cannot be undone.</p>
        <DeleteButton
          action={deleteUnit.bind(null, id, unit.id)}
          label="Delete unit"
          confirmMessage="Delete this unit? This cannot be undone."
        />
      </section>
    </main>
  );
}
