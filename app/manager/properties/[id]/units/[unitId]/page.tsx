import { notFound } from "next/navigation";
import { DeleteButton } from "@/components/delete-button";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { requireManagerFilters } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { deleteUnit, updateUnit } from "../../../actions";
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

  return (
    <main className="page-narrow">
      <PageHeader
        title={`Unit ${unit.unitNumber}`}
        badge={<StatusBadge status={unit.status} />}
        description={unit.property.name}
        back={{ href: `/manager/properties/${id}`, label: `Back to ${unit.property.name}` }}
      />

      <section className="card">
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
