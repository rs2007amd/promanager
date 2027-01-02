import type { AccountEvent, CompanyEvent } from "@/lib/generated/prisma/client";
import { LocalTime } from "@/components/local-time";

const verbs = {
  CREATED: "added manager",
  DISABLED: "disabled",
  ENABLED: "enabled",
  ACCESS_CHANGED: "changed the properties of",
  TWO_STEP_RESET: "reset the two-step login of",
  INVITED: "invited",
  INVITE_CANCELLED: "cancelled the invitation of",
  INVITE_RESENT: "sent the invitation again to",
  JOINED: "invited, and now joined:",
  REMOVED: "removed",
} satisfies Record<AccountEvent["action"], string>;

const companyVerbs = {
  CREATED: "added the company",
  RENAMED: "renamed the company",
  OWNER_CHANGED: "changed the owner of",
  DISABLED: "disabled the company",
  ENABLED: "enabled the company",
  TRIAL_STARTED: "started the free trial of",
  TRIAL_CHANGED: "changed the end of the free trial of",
  TRIAL_ENDED: "ended the free trial of",
  PLAN_CHANGED: "changed the plan of",
  READ_ONLY_ON: "made read-only:",
  READ_ONLY_OFF: "ended read-only for",
  CANCEL_PLANNED: "will end the subscription of",
  CANCEL_UNDONE: "keeps the subscription of",
  PAYMENT_FAILED: "couldn't charge",
} satisfies Record<CompanyEvent["action"], string>;

const companyDetails: Partial<Record<CompanyEvent["action"], string>> = {
  RENAMED: "Name",
  OWNER_CHANGED: "Owner",
  TRIAL_STARTED: "Trial",
  TRIAL_CHANGED: "Trial",
  TRIAL_ENDED: "Plan",
  PLAN_CHANGED: "Plan",
  READ_ONLY_OFF: "Plan",
  CANCEL_PLANNED: "Subscription",
  PAYMENT_FAILED: "Amount",
};

// What the extra line of an account event is about. The others have a reason.
const details: Partial<Record<AccountEvent["action"], string>> = {
  CREATED: "Access",
  ACCESS_CHANGED: "Access",
  INVITED: "To",
  INVITE_CANCELLED: "Company",
  INVITE_RESENT: "To",
  JOINED: "Company",
  REMOVED: "Company",
};

const isAboutCompany = (e: AccountEvent | CompanyEvent): e is CompanyEvent => "companyName" in e;

// What the list shows of either kind of event
const describe = (e: AccountEvent | CompanyEvent) =>
  isAboutCompany(e)
    ? { verb: companyVerbs[e.action], subject: e.companyName, label: companyDetails[e.action] ?? "Reason", detail: e.detail }
    : {
        verb: verbs[e.action],
        subject: e.userEmail,
        label: details[e.action] ?? "Reason",
        detail: e.reason,
      };

export function HistoryList({ events }: { events: (AccountEvent | CompanyEvent)[] }) {
  if (events.length === 0) return <div className="empty py-10">Nothing yet.</div>;

  return (
    <ul className="space-y-2">
      {events.map((e) => ({ ...describe(e), id: e.id, actorEmail: e.actorEmail, createdAt: e.createdAt })).map((e) => (
        <li key={e.id} className="card space-y-1 p-4 text-sm sm:p-4">
          <p className="break-words">
            <span className="font-medium">{e.actorEmail}</span> {e.verb}{" "}
            <span className="font-medium">{e.subject}</span>
          </p>
          {e.detail && <p className="break-words text-muted">{e.label}: {e.detail}</p>}
          <p className="text-xs text-muted"><LocalTime date={e.createdAt} /></p>
        </li>
      ))}
    </ul>
  );
}
