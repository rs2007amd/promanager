import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { requireAdmin } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { tablesMissing } from "@/lib/property-access";
import { changeCreator } from "./actions";
import { CreatorForm } from "./creator-form";

export const metadata: Metadata = { title: "Properties" };

export default async function AdminPropertiesPage() {
  await requireAdmin();

  // Names only; admins don't see leases or payments
  const [properties, managers, creators] = await Promise.all([
    prisma.property.findMany({
      select: { id: true, name: true, companyId: true, company: { select: { name: true } } },
      orderBy: [{ company: { name: "asc" } }, { name: "asc" }],
    }),
    prisma.user.findMany({
      where: { role: "MANAGER" },
      select: { id: true, name: true, email: true, companyId: true, accountState: { select: { disabledAt: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.propertyCreator.findMany().catch((error) => {
      // Before the migration has run nobody is recorded
      if (!tablesMissing(error)) throw error;
      return [];
    }),
  ]);
  const creatorOf = new Map(creators.map((c) => [c.propertyId, c.userId]));

  return (
    <main className="page">
      <PageHeader
        title="Properties"
        description="The manager who created a property can remove managers it was shared with. New properties record this by themselves. For older ones, choose the manager here; they get the property if they don't have it."
      />
      {properties.length === 0 ? (
        <div className="empty py-10">There are no properties yet.</div>
      ) : (
        <ul className="space-y-2">
          {properties.map((p) => {
            const current = creatorOf.get(p.id) ?? "";
            return (
              <li key={p.id} className="card flex flex-wrap items-center justify-between gap-4 p-4 sm:p-4">
                <span className="min-w-0 break-words">
                  <span className="block font-medium">{p.name}</span>
                  <span className="block text-xs text-muted">{p.company.name}</span>
                </span>
                <CreatorForm
                  action={changeCreator.bind(null, p.id)}
                  property={p.name}
                  current={current}
                  managers={managers
                    .filter((m) => m.companyId === p.companyId && (!m.accountState?.disabledAt || m.id === current))
                    .map((m) => ({
                      id: m.id,
                      label: `${m.name} (${m.email})${m.accountState?.disabledAt ? ", disabled" : ""}`,
                    }))}
                />
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
