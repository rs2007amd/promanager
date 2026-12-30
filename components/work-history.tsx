import type { WorkEvent } from "@/lib/generated/prisma/client";
import { formatDateTime } from "@/app/admin/format";

const verbs = {
  CONTRACTOR_ADDED: "added the contractor",
  CONTRACTOR_CHANGED: "changed the contractor",
  CONTRACTOR_REMOVED: "removed the contractor",
  ASSIGNED: "assigned the request",
  UNASSIGNED: "took the assignment off",
  SCHEDULED: "set the visit",
  VISIT_CANCELLED: "cancelled the visit",
  LINK_SENT: "sent the job link again",
  CONFIRMED: "confirmed the visit",
  NOTE_ADDED: "added a note",
  PHOTO_ADDED: "added a photo",
  PHOTO_REMOVED: "removed a photo",
  COMPLETED: "completed the request",
  REOPENED: "reopened the request",
  COST_SET: "recorded the cost",
} satisfies Record<WorkEvent["action"], string>;

// The cost belongs in the sentence: "$90.00", or "$90.00 to $125.50" for a change
function sentence({ action, detail }: WorkEvent): string {
  if (action !== "COST_SET" || !detail) return verbs[action];
  return detail.includes(" to ") ? `changed the cost from ${detail}` : `${verbs[action]}: ${detail}`;
}

export function WorkHistory({ events }: { events: (WorkEvent & { request?: { title: string } | null })[] }) {
  if (events.length === 0) return <div className="empty py-10">Nothing yet.</div>;
  return (
    <ul className="space-y-2">
      {events.map((e) => (
        <li key={e.id} className="card space-y-1 p-4 text-sm sm:p-4">
          <p className="break-words">
            <span className="font-medium">{e.actorName}</span> {sentence(e)}
            {e.request && <span className="text-muted"> ({e.request.title})</span>}
          </p>
          {e.detail && e.action !== "COST_SET" && <p className="break-words whitespace-pre-line text-muted">{e.detail}</p>}
          <p className="text-xs text-muted">{formatDateTime(e.createdAt)}</p>
        </li>
      ))}
    </ul>
  );
}
