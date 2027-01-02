import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { DeleteButton } from "@/components/delete-button";
import { LockedForm } from "@/components/locked";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { UpgradePrompt } from "@/components/upgrade-prompt";
import { requireManagerFilters } from "@/lib/authz";
import { UNIT_LIMIT } from "@/lib/plan-rules";
import { getArchivedUnits, getLimits } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { getPropertyCreator, getPropertyManagers, getShareChoices } from "@/lib/property-access";
import { createUnit, deleteProperty, removeManagerFromProperty, restoreUnit, sharePropertyWithManager, updateProperty } from "../actions";
import { PropertyForm } from "../property-form";
import { ShareForm } from "../share-form";
import { UnitForm } from "../unit-form";

export default async function PropertyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const mine = await requireManagerFilters();
  const { id } = await params;

  const property = await prisma.property.findUnique({
    where: { ...mine.property, id },
    include: { units: { orderBy: { unitNumber: "asc" } }, company: { select: { ownerId: true } } },
  });
  if (!property) notFound();
  const [archivedIds, managers, creatorId, choices, { readOnly, unitsFull }] = await Promise.all([
    getArchivedUnits(mine.companyId),
    getPropertyManagers(property),
    getPropertyCreator(id),
    getShareChoices(property),
    getLimits(mine.companyId),
  ]);
  const units = property.units.filter((u) => !archivedIds.has(u.id));
  const archivedUnits = property.units.filter((u) => archivedIds.has(u.id));
  const isCreator = creatorId === mine.userId;

  return (
    <main className="page">
      <PageHeader
        title={property.name}
        description={`${property.address}, ${property.city}, ${property.state} ${property.zip}`}
        back={{ href: "/manager/properties", label: "All properties" }}
      />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-5">
        <section className="space-y-4 lg:col-span-3">
          <h2 className="section-title">Units ({units.length})</h2>
          {units.length === 0 ? (
            <div className="empty py-10">No units yet.{!readOnly && !unitsFull && " Add one below."}</div>
          ) : (
            <div className="table-wrap table-cards">
              <table className="table">
                <thead>
                  <tr>
                    <th>Unit</th>
                    <th>Beds</th>
                    <th>Baths</th>
                    <th>Rent</th>
                    <th>Status</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {units.map((u) => (
                    <tr key={u.id}>
                      <td className="font-medium">
                        <span className="md:hidden">Unit </span>
                        {u.unitNumber}
                      </td>
                      <td data-label="Beds">{u.bedrooms}</td>
                      <td data-label="Baths">{Number(u.bathrooms)}</td>
                      <td data-label="Rent" className="tabular-nums">${Number(u.monthlyRent).toLocaleString()}</td>
                      <td data-label="Status">
                        <StatusBadge status={u.status} />
                      </td>
                      <td className="text-right">
                        <Link
                          href={`/manager/properties/${property.id}/units/${u.id}`}
                          className="btn btn-secondary btn-sm"
                        >
                          {readOnly ? "View" : "Edit"}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!readOnly && (
            <div className="card space-y-4">
              <h3 className="section-title">Add a unit</h3>
              {unitsFull ? (
                <UpgradePrompt text={UNIT_LIMIT} isOwner={property.company.ownerId === mine.userId} />
              ) : (
                <UnitForm action={createUnit.bind(null, property.id)} submitLabel="Add unit" />
              )}
            </div>
          )}

          {archivedUnits.length > 0 && (
            <div className="card space-y-3">
              <h3 className="section-title">Archived units ({archivedUnits.length})</h3>
              <p className="text-sm text-muted">Their leases and maintenance history are kept. They don&apos;t count for your plan.{(readOnly || unitsFull) && " You can't restore them right now, because your plan has no room for more units."}</p>
              <ul className="space-y-3">
                {archivedUnits.map((u) => (
                  <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium">Unit {u.unitNumber}</span>
                    <fieldset disabled={readOnly || unitsFull}>
                      <ActionButton action={restoreUnit.bind(null, property.id, u.id)} label="Restore" />
                    </fieldset>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <aside className="space-y-8 lg:col-span-2">
          <section className="card space-y-4">
            <h2 className="section-title">Details</h2>
            <LockedForm locked={readOnly}>
              <PropertyForm
                action={updateProperty.bind(null, property.id)}
                submitLabel="Save changes"
                defaults={{
                  name: property.name,
                  address: property.address,
                  city: property.city,
                  state: property.state,
                  zip: property.zip,
                  propertyType: property.propertyType,
                }}
              />
            </LockedForm>
          </section>

          <section className="card space-y-4">
            <h2 className="section-title">Share with another manager</h2>
            <div className="text-sm">
              <p className="text-muted">Managers who have this property:</p>
              <ul className="mt-1 space-y-2">
                {managers.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 break-words">
                      <span className="font-medium">{m.name}</span>
                      {m.id === mine.userId && " (you)"}
                      {m.id === creatorId && <span className="text-muted">, creator</span>}
                      {m.hasAll && <span className="text-muted">, has all properties</span>}
                    </span>
                    {isCreator && m.id !== mine.userId && !m.hasAll && (
                      <ActionButton
                        action={removeManagerFromProperty.bind(null, property.id, m.id)}
                        label="Remove"
                        confirmMessage={`Remove ${m.name} from this property? They will no longer see it or its leases, rent and maintenance.`}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <p className="text-sm text-muted">
              They can see and change everything here: units, tenants, leases, rent and maintenance. Only {isCreator ? "you" : "the manager who created this property"} or an admin can remove
              them later.
            </p>
            <LockedForm locked={readOnly}>
              <ShareForm action={sharePropertyWithManager.bind(null, property.id)} managers={choices.map((m) => ({ name: m.name, email: m.email! }))} />
            </LockedForm>
          </section>

          <section className="card-danger space-y-3">
            <h2 className="section-title text-danger">Danger zone</h2>
            <p className="text-sm text-muted">Deletes the property and its empty units. This cannot be undone.</p>
            <DeleteButton
              action={deleteProperty.bind(null, property.id)}
              label="Delete property"
              confirmMessage="Delete this property and its empty units? This cannot be undone."
            />
          </section>
        </aside>
      </div>
    </main>
  );
}
