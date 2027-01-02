import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { DeleteButton } from "@/components/delete-button";
import { ArrowRightIcon } from "@/components/icons";
import { LockedForm } from "@/components/locked";
import { LocalTime } from "@/components/local-time";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { requireManagerFilters } from "@/lib/authz";
import { isReadOnly } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { getContact } from "@/lib/tenant-contact";
import { getInviteHistory } from "@/lib/tenant-invites";
import { cancelTenantInvite, deleteTenant, sendPasswordReset, sendTenantInvitation, updateTenant } from "../actions";
import { TenantForm } from "../tenant-form";
import { InviteAtForm } from "./invitation";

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
  const [contact, history] = await Promise.all([getContact(id), getInviteHistory(id)]);
  const { status, invitation, hasLogin } = contact;
  const canEdit = (await prisma.tenant.count({ where: { ...mine.editableTenant, id } })) > 0;

  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" });

  return (
    <main className="page">
      <PageHeader
        title={contact.greyName ? <span className="text-muted">{contact.name}</span> : contact.name}
        description={contact.subtitle}
        badge={status !== "JOINED" && <StatusBadge status={status} />}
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
                  login={hasLogin}
                  nameRequired={hasLogin || status === "NO_LOGIN"}
                  defaults={{
                    name: tenant.user.name,
                    email: tenant.user.email ?? "",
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

          {history.length > 0 && (
            <section className="space-y-4">
              <h2 className="section-title">History</h2>
              <ul className="space-y-2">
                {history.map((h) => (
                  <li key={h.key} className="card space-y-1 p-4 text-sm sm:p-4">
                    <p className="break-words">
                      <span className="font-medium">{h.who}</span> {h.what}
                    </p>
                    <p className="text-xs text-muted"><LocalTime date={h.at} /></p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {canEdit && (
          <aside className="space-y-8 lg:col-span-2">
            {contact.canBeInvited && (
              <section className="card space-y-4">
                <h2 className="section-title">{invitation ? (status === "INVITED" ? "Invited" : "Invitation expired") : "Invitation"}</h2>
                <p className="text-sm break-words text-muted">
                  {invitation ? (
                    <>
                      Sent to <span className="font-medium break-all text-foreground">{invitation.email}</span>. The link{" "}
                      {status === "INVITED" ? "works until" : "stopped working on"} <LocalTime date={invitation.expiresAt} dayOnly />.
                      {!hasLogin && " You can add a lease and charges already. Emails about them go to this address."}
                    </>
                  ) : hasLogin ? (
                    "They haven't used their account yet. Invite them to choose their own password, which replaces the temporary one."
                  ) : status === "INVITE_CANCELLED" ? (
                    "The invitation was cancelled. They can't sign in and get no emails."
                  ) : (
                    "They have no login, and you record their payments yourself. If they have an email address, you can invite them."
                  )}
                </p>
                {/* On every invitation, so it doesn't give away who has an account */}
                {invitation && !hasLogin && (
                  <p className="text-sm text-muted">
                    If they already have a PropManager account with another company, they can&apos;t accept. Ask them for another email address.
                  </p>
                )}
                <LockedForm locked={readOnly} note="Your company is read-only, so nobody can be invited.">
                  <div className="space-y-4">
                    {(invitation || hasLogin) && (
                      <ActionButton action={sendTenantInvitation.bind(null, tenant.id)} label={invitation ? "Resend" : "Send invitation"} variant={status === "INVITE_EXPIRED" ? "primary" : "secondary"} />
                    )}
                    {!hasLogin && <InviteAtForm action={sendTenantInvitation.bind(null, tenant.id)} email={invitation?.email} />}
                  </div>
                </LockedForm>
                {invitation && (
                  <ActionButton
                    action={cancelTenantInvite.bind(null, tenant.id)}
                    label="Cancel invitation"
                    confirmMessage={`Cancel the invitation to ${invitation.email}? The link in the email stops working.${hasLogin ? "" : " They get no more emails about rent or charges either."}`}
                  />
                )}
              </section>
            )}

            {hasLogin && !invitation && (
            <section className="card space-y-3">
              <h2 className="section-title">Login</h2>
              <p className="text-sm text-muted">
                Tenants can change their password themselves, or use &ldquo;Forgot password?&rdquo; when signing in. You
                can also email them a link to choose a new one. You don&rsquo;t see their password, and the current one
                works until they do.
              </p>
              <ActionButton
                action={sendPasswordReset.bind(null, tenant.id)}
                label="Send password reset email"
                confirmMessage={`Send a password reset email to ${tenant.user.email}?`}
              />
            </section>
            )}

            <section className="card-danger space-y-3">
              <h2 className="section-title text-danger">Danger zone</h2>
              <p className="text-sm text-muted">
                {hasLogin
                  ? "Deletes the tenant and their login. This cannot be undone."
                  : `Removes this tenant from your company${invitation ? " and ends the invitation" : ""}. They have no login with you, so no PropManager account is deleted. This cannot be undone.`}
              </p>
              <DeleteButton
                action={deleteTenant.bind(null, tenant.id, hasLogin)}
                label="Delete tenant"
                confirmMessage={hasLogin ? "Delete this tenant and their login? This cannot be undone." : "Remove this tenant from your company? No PropManager account is deleted. This cannot be undone."}
              />
            </section>
          </aside>
        )}
      </div>
    </main>
  );
}
