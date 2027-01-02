import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { getRemoved } from "@/lib/accounts";
import { requireAdmin } from "@/lib/authz";
import { isCompanyDisabled } from "@/lib/company-status";
import { canBeUnused, toUsage, usageSelect } from "@/lib/disable-unused";
import { disableDate } from "@/lib/inactivity";
import { prisma } from "@/lib/prisma";
import { getManagerProperties } from "@/lib/property-access";
import { roleLabels } from "@/lib/roles";
import { getContact } from "@/lib/tenant-contact";
import { LocalTime } from "@/components/local-time";
import { formatLastActive } from "../../format";
import { HistoryList } from "../../history-list";
import { changeAccount, changeProperties, resetAccountTwoStep } from "../actions";
import { ChangeAccountForm } from "../change-account-form";
import { ChangePropertiesForm } from "../change-properties-form";
import { ResetTwoStepForm } from "../reset-two-step-form";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireAdmin();
  const { id } = await params;

  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
      accountState: true,
      twoStep: { select: { createdAt: true } },
      companyId: true,
      company: { select: { name: true, ownerId: true } },
      events: { orderBy: { createdAt: "desc" }, take: 20 },
      // Only whether there is one; admins don't see lease details
      tenant: { select: { id: true, leases: { where: { status: { in: ["ACTIVE", "PENDING"] } }, select: { id: true }, take: 1 } } },
    },
  });
  if (!user) notFound();
  const companyDisabled = !!user.companyId && (await isCompanyDisabled(user.companyId));

  // Set while a warning about not using the account is in effect
  const unused = await prisma.user.findFirst({ where: { AND: [canBeUnused, { id }] }, select: usageSelect });
  const disablesOn = unused && disableDate(toUsage(unused));

  const isManager = user.role === "MANAGER";
  // Names only; admins don't see leases or payments
  const [properties, access] = isManager && user.companyId
    ? await Promise.all([
        prisma.property.findMany({
          where: { companyId: user.companyId },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        }),
        getManagerProperties(id),
      ])
    : [[], null];

  const disabledAt = user.accountState?.disabledAt;
  const removed = !!disabledAt && (await getRemoved([id])).has(id);
  const isOwner = user.company?.ownerId === id;
  // A tenant who hasn't set up an account yet, or never will
  const contact = user.tenant && !user.email ? await getContact(user.tenant.id) : null;
  const hasLease = !!user.tenant?.leases.length;

  return (
    <main className="page">
      <PageHeader
        title={contact?.greyName ? <span className="text-muted">{contact.name}</span> : (contact?.name ?? user.name)}
        description={user.email ?? contact?.subtitle}
        back={{ href: "/admin", label: "All accounts" }}
        badge={<StatusBadge status={removed ? "REMOVED" : disabledAt ? "DISABLED" : (contact?.status ?? "ACTIVE")} />}
      />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-5">
        <div className="space-y-8 lg:col-span-3">
          <section className="card">
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <Detail label="Role">{roleLabels[user.role]}</Detail>
              {user.company && <Detail label="Company">{`${user.company.name}${companyDisabled ? " (disabled)" : ""}`}</Detail>}
              <Detail label="Last active">{formatLastActive(user.accountState?.lastActiveAt)}</Detail>
              <Detail label="Two-step login">
                {user.twoStep ? <>On since <LocalTime date={user.twoStep.createdAt} /></> : user.role === "TENANT" ? "Off (optional)" : "Not set up yet"}
              </Detail>
              <Detail label="Created"><LocalTime date={user.createdAt} /></Detail>
              {disabledAt && <Detail label="Disabled"><LocalTime date={disabledAt} /></Detail>}
              {disablesOn && <Detail label="Warned; will be disabled if not used by"><LocalTime date={disablesOn} /></Detail>}
              {user.tenant && <Detail label="Active or upcoming lease">{hasLease ? "Yes" : "No"}</Detail>}
            </dl>
          </section>
          {isManager && (
            <section className="card space-y-4">
              <h2 className="section-title">Properties</h2>
              {isOwner ? (
                <p className="text-sm text-muted">They own {user.company?.name}, so they always have all of its properties.</p>
              ) : (
                <ChangePropertiesForm
                  action={changeProperties.bind(null, user.id)}
                  properties={properties}
                  current={access}
                />
              )}
            </section>
          )}
          <section className="space-y-4">
            <h2 className="section-title">History</h2>
            <HistoryList events={user.events} />
          </section>
        </div>

        <aside className="space-y-8 lg:col-span-2">
          {user.twoStep && user.role !== "ADMIN" && (
            <section className="card space-y-4">
              <h2 className="section-title">Reset two-step login</h2>
              <p className="text-sm text-muted">
                For someone who lost their device and their recovery codes. They are signed out everywhere.{" "}
                {isManager ? "They set it up again the next time they sign in." : "They can turn it on again themselves."}
              </p>
              <p className="alert alert-info">
                Make sure it&apos;s really them first, for example by calling them on a number you already have.
              </p>
              <ResetTwoStepForm action={resetAccountTwoStep.bind(null, user.id)} />
            </section>
          )}
          {user.id === session.user.id ? (
            <section className="card text-sm text-muted">
              This is your own account. Only another admin can disable it.
            </section>
          ) : (
            <section className={`${disabledAt ? "card" : "card-danger"} space-y-4`}>
              <h2 className="section-title">{removed ? "Restore account" : disabledAt ? "Enable account" : "Disable account"}</h2>
              <p className="text-sm text-muted">
                {removed
                  ? "They were removed from their company. Enabling the account puts them back, with the same properties as before."
                  : disabledAt
                  ? "They can sign in again with the same password."
                  : "They are signed out at once and can't sign in. Nothing is deleted, and you can enable the account again."}
              </p>
              {!disabledAt && hasLease && (
                <p className="alert alert-info">
                  This tenant has a lease. They won&apos;t be able to pay rent online or ask for repairs here, and rent
                  charges and reminder emails continue.
                </p>
              )}
              <ChangeAccountForm
                key={String(!!disabledAt)}
                action={changeAccount.bind(null, user.id, !disabledAt)}
                disabled={!!disabledAt}
              />
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}
