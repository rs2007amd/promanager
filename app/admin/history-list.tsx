import type { AccountEvent, CompanyEvent } from "@/lib/generated/prisma/client";
import { formatDateTime } from "./format";

const verbs = {
  CREATED: "added manager",
  DISABLED: "disabled",
  ENABLED: "enabled",
  ACCESS_CHANGED: "changed the properties of",
  TWO_STEP_RESET: "reset the two-step login of",
  INVITED: "invited",
  INVITE_CANCELLED: "cancelled the invitation of",
  JOINED: "invited, and now joined:",
  REMOVED: "removed",
} satisfies Record<AccountEvent["action"], string>;

const companyVerbs = {
  CREATED: "added the company",
  RENAMED: "renamed the company",
  OWNER_CHANGED: "changed the owner of",
  DISABLED: "disabled the company",
  ENABLED: "enabled the company",
} satisfies Record<CompanyEvent["action"], string>;

const companyDetails = { CREATED: "Reason", RENAMED: "Name", OWNER_CHANGED: "Owner", DISABLED: "Reason", ENABLED: "Reason" };

// What the extra line of an account event is about. The others have a reason.
const details: Partial<Record<AccountEvent["action"], string>> = {
  CREATED: "Access",
  ACCESS_CHANGED: "Access",
  INVITED: "To",
  INVITE_CANCELLED: "Company",
  JOINED: "Company",
  REMOVED: "Company",
};

const isAboutCompany = (e: AccountEvent | CompanyEvent): e is CompanyEvent => "companyName" in e;

// What the list shows of either kind of event
const describe = (e: AccountEvent | CompanyEvent) =>
  isAboutCompany(e)
    ? { verb: companyVerbs[e.action], subject: e.companyName, label: companyDetails[e.action], detail: e.detail }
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
          <p className="text-xs text-muted">{formatDateTime(e.createdAt)}</p>
        </li>
      ))}
    </ul>
  );
}
