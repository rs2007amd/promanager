import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { requireAdmin } from "@/lib/authz";
import { getCompanyEvents } from "@/lib/companies";
import { getCompanyPlaces } from "@/lib/company-place";
import { getDisabledCompanies } from "@/lib/company-status";
import { isSubscribed, planNames } from "@/lib/plan-rules";
import { getAllPlans } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { timeZoneOf, todayAt } from "@/lib/time-zone";
import { toDateInput } from "@/lib/visits";
import { LocalTime } from "@/components/local-time";
import { changeCompanyStatus, changeTrial, createCompany, updateCompany } from "./actions";
import { AddCompanyForm, CompanyForm, CompanyStatusForm, TrialForm } from "./company-forms";

export const metadata: Metadata = { title: "Companies" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default async function CompaniesPage() {
  await requireAdmin();

  // Counts only; admins don't see leases or payments
  const [companies, people, tenants, disabledCompanies, created, plans] = await Promise.all([
    prisma.company.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { properties: true } } } }),
    prisma.user.findMany({
      where: { role: { in: ["ADMIN", "MANAGER"] } },
      select: { id: true, name: true, email: true, role: true, companyId: true, accountState: { select: { disabledAt: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.user.groupBy({ by: ["companyId"], where: { role: "TENANT" }, _count: true }),
    getDisabledCompanies(),
    getCompanyEvents({ action: "CREATED" }),
    getAllPlans(),
  ]);
  const placeOf = await getCompanyPlaces(companies.map((c) => c.id));
  const addedBy = new Map(created.map((e) => [e.companyId, e]));
  const tenantsOf = new Map(tenants.map((t) => [t.companyId, t._count]));

  return (
    <main className="page">
      <PageHeader
        title="Companies"
        description="Managers only see the properties, tenants, leases, payments and repairs of their own company. A manager who owns a company always has all of its properties, and can invite and remove its managers."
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
            const disabledAt = disabledCompanies.get(c.id);
            const added = addedBy.get(c.id);
            const { plan, units } = plans.get(c.id) ?? { plan: null, units: 0 };
            const owner = people.find((p) => p.id === c.ownerId);
            return (
              <li key={c.id} className="card space-y-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="section-title min-w-0 break-words">{c.name}</h2>
                    <StatusBadge status={disabledAt ? "DISABLED" : "ACTIVE"} />
                  </div>
                  <p className="text-sm text-muted">
                    {[
                      plural(managers.length, "manager", "managers"),
                      plural(tenantsOf.get(c.id) ?? 0, "tenant", "tenants"),
                      plural(c._count.properties, "property", "properties"),
                      c.onlinePayments ? "rent paid online or by hand" : "rent paid by hand only",
                    ].join(" · ")}
                  </p>
                  <p className="break-words text-xs text-muted">
                    Added by: {added ? <>{added.actorEmail}, <LocalTime date={added.createdAt} /></> : "Not recorded"}
                    {disabledAt && <> · Disabled <LocalTime date={disabledAt} /></>}
                  </p>
                  {plan && (
                    <p className="text-sm">
                      <span className="font-medium">{planNames[plan.status]} plan</span>
                      <span className="text-muted">
                        {` · ${plural(units, "unit", "units")}`}
                        {plan.status === "TRIAL" && plan.trialEndsAt && <> · trial ends <LocalTime date={plan.trialEndsAt} dayOnly /></>}
                        {plan.subscriptionStatus === "past_due" && " · last payment failed"}
                        {isSubscribed(plan.subscriptionStatus) && plan.cancelAt && <> · subscription ends <LocalTime date={plan.cancelAt} dayOnly /></>}
                      </span>
                    </p>
                  )}
                </div>
                <Link href={`/admin/companies/${c.id}`} className="btn btn-secondary btn-sm">
                  Managers and invitations
                </Link>
                {owner?.role !== "MANAGER" && (
                  <p className="alert alert-info">
                    {owner
                      ? `The owner, ${owner.email}, is an admin account, which can't open the manager pages. `
                      : "This company has no owner. "}
                    To let someone run their own team, choose one of the company&apos;s managers as Owner and save.
                  </p>
                )}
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
                {plan && plan.status !== "INTERNAL" && !isSubscribed(plan.subscriptionStatus) && (
                  <TrialForm
                    action={changeTrial.bind(null, c.id)}
                    id={c.id}
                    today={toDateInput(todayAt(placeOf(c.id)))}
                    trialEndsAt={plan.trialEndsAt ? toDateInput(todayAt(placeOf(c.id), plan.trialEndsAt)) : ""}
                    timeZone={timeZoneOf(placeOf(c.id))}
                  />
                )}
                <CompanyStatusForm
                  key={String(!!disabledAt)}
                  action={changeCompanyStatus.bind(null, c.id, !disabledAt)}
                  id={c.id}
                  name={c.name}
                  disabled={!!disabledAt}
                />
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
