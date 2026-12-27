import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { requireAdmin } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { createCompany, updateCompany } from "./actions";
import { AddCompanyForm, CompanyForm } from "./company-forms";

export const metadata: Metadata = { title: "Companies" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default async function CompaniesPage() {
  await requireAdmin();

  // Counts only; admins don't see leases or payments
  const [companies, people, tenants] = await Promise.all([
    prisma.company.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { properties: true } } } }),
    prisma.user.findMany({
      where: { role: { in: ["ADMIN", "MANAGER"] } },
      select: { id: true, name: true, email: true, role: true, companyId: true, accountState: { select: { disabledAt: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.user.groupBy({ by: ["companyId"], where: { role: "TENANT" }, _count: true }),
  ]);
  const tenantsOf = new Map(tenants.map((t) => [t.companyId, t._count]));

  return (
    <main className="page">
      <PageHeader
        title="Companies"
        description="Managers only see the properties, tenants, leases, payments and repairs of their own company. The owner is for your records and gives no extra access."
      />

      <section className="card max-w-xl space-y-4">
        <h2 className="section-title">Add a company</h2>
        <AddCompanyForm action={createCompany} />
      </section>

      {companies.length === 0 ? (
        <div className="empty py-10">There are no companies yet.</div>
      ) : (
        <ul className="space-y-4">
          {companies.map((c) => {
            const managers = people.filter((p) => p.companyId === c.id);
            const owners = people.filter(
              (p) => p.id === c.ownerId || ((p.role === "ADMIN" || p.companyId === c.id) && !p.accountState?.disabledAt)
            );
            return (
              <li key={c.id} className="card space-y-4">
                <div>
                  <h2 className="section-title break-words">{c.name}</h2>
                  <p className="text-sm text-muted">
                    {[
                      plural(managers.length, "manager", "managers"),
                      plural(tenantsOf.get(c.id) ?? 0, "tenant", "tenants"),
                      plural(c._count.properties, "property", "properties"),
                      c.onlinePayments ? "rent paid online or by hand" : "rent paid by hand only",
                    ].join(" · ")}
                  </p>
                </div>
                <CompanyForm
                  action={updateCompany.bind(null, c.id)}
                  id={c.id}
                  name={c.name}
                  ownerId={c.ownerId ?? ""}
                  owners={owners.map((o) => ({
                    id: o.id,
                    label: `${o.name} (${o.email})${o.role === "ADMIN" ? ", admin" : ""}${o.accountState?.disabledAt ? ", disabled" : ""}`,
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
