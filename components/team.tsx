import { cancelInvite, removeTeamManager, saveContactEmail, sendAgain, sendInvitation } from "@/app/team-actions";
import type { getTeam } from "@/lib/team";
import { ActionButton } from "./action-button";
import { ContactEmailForm } from "./contact-email-form";
import { InviteForm } from "./invite-form";
import { LocalTime } from "./local-time";
import { LockedForm } from "./locked";
import { Badge, StatusBadge } from "./status-badge";

// The managers of one company, for its owner and for admins
export function Team({ team, readOnly }: { team: NonNullable<Awaited<ReturnType<typeof getTeam>>>; readOnly: boolean }) {
  const { company, contactEmail, properties, managers, invitations } = team;

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-5">
      <div className="space-y-8 lg:col-span-3">
        <section className="space-y-4">
          <h2 className="section-title">Managers ({managers.filter((m) => m.status === "ACTIVE").length})</h2>
          {managers.length === 0 && <div className="empty py-10">No managers yet. Invite the first one.</div>}
          <ul className="space-y-2">
            {managers.map((m) => (
              <li key={m.id} className="card flex flex-wrap items-start justify-between gap-3 p-4 text-sm sm:p-4">
                <div className="min-w-0 space-y-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-medium break-words">
                      {m.name}
                      {m.isYou && " (you)"}
                    </span>
                    {m.isOwner && <Badge tone="brand">Owner</Badge>}
                    {m.status !== "ACTIVE" && <StatusBadge status={m.status} />}
                  </p>
                  <p className="break-all text-muted">{m.email}</p>
                  <p className="break-words text-xs text-muted">
                    {m.status === "REMOVED"
                      ? "Can't sign in. Invite them again to let them back in."
                      : m.status === "DISABLED"
                        ? "Can't sign in. Only an admin can enable this account."
                        : m.access}
                  </p>
                </div>
                {m.status === "ACTIVE" && !m.isOwner && !m.isYou && (
                  <ActionButton
                    action={removeTeamManager.bind(null, company.id, m.id)}
                    label="Remove"
                    confirmMessage={`Remove ${m.name} from ${company.name}? They are signed out at once and can't sign in. Tenants, leases and payments stay.`}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-4">
          <h2 className="section-title">Invitations ({invitations.length})</h2>
          {invitations.length === 0 ? (
            <div className="empty py-10">Nobody is invited right now.</div>
          ) : (
            <ul className="space-y-2">
              {invitations.map((i) => (
                <li key={i.id} className="card flex flex-wrap items-start justify-between gap-3 p-4 text-sm sm:p-4">
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium break-all">{i.email}</p>
                    <p className="break-words text-muted">{i.access}</p>
                    <p className="break-words text-xs text-muted">
                      Invited by {i.invitedBy}. {i.expired ? "The link has expired." : <>The link works until <LocalTime date={i.expiresAt} dayOnly />.</>}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <fieldset disabled={readOnly}>
                      <ActionButton action={sendAgain.bind(null, company.id, i.id)} label="Send again" />
                    </fieldset>
                    <ActionButton
                      action={cancelInvite.bind(null, company.id, i.id)}
                      label="Cancel"
                      confirmMessage={`Cancel the invitation to ${i.email}? The link in the email stops working.`}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <aside className="space-y-8 lg:col-span-2">
        <section className="card space-y-4">
          <h2 className="section-title">Invite a manager</h2>
          <p className="text-sm text-muted">
            They get an email with a link. When they accept, they join {company.name} and no other company, and set up
            two-step login.
          </p>
          <LockedForm locked={readOnly} note="This company is read-only, so nobody can be invited.">
            <InviteForm action={sendInvitation.bind(null, company.id)} properties={properties} />
          </LockedForm>
        </section>
        <section className="card space-y-4">
          <h2 className="section-title">Contact for tenants</h2>
          <p className="text-sm text-muted">
            Where tenants of {company.name} can write with questions. It is shown in the emails they get, such as rent
            reminders and news about charges and repairs.
          </p>
          <ContactEmailForm action={saveContactEmail.bind(null, company.id)} current={contactEmail} />
        </section>
      </aside>
    </div>
  );
}
