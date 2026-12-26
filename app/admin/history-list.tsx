import type { AccountEvent } from "@/lib/generated/prisma/client";
import { formatDateTime } from "./format";

const verbs = {
  CREATED: "added manager",
  DISABLED: "disabled",
  ENABLED: "enabled",
  ACCESS_CHANGED: "changed the properties of",
} satisfies Record<AccountEvent["action"], string>;

export function HistoryList({ events }: { events: AccountEvent[] }) {
  if (events.length === 0) return <div className="empty py-10">Nothing yet.</div>;

  return (
    <ul className="space-y-2">
      {events.map((e) => (
        <li key={e.id} className="card space-y-1 p-4 text-sm sm:p-4">
          <p className="break-words">
            <span className="font-medium">{e.actorEmail}</span> {verbs[e.action]}{" "}
            <span className="font-medium">{e.userEmail}</span>
          </p>
          {e.reason && <p className="break-words text-muted">{e.action === "CREATED" || e.action === "ACCESS_CHANGED" ? "Access" : "Reason"}: {e.reason}</p>}
          <p className="text-xs text-muted">{formatDateTime(e.createdAt)}</p>
        </li>
      ))}
    </ul>
  );
}
