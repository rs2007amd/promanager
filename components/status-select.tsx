"use client";

import { useTransition } from "react";
import { RequestStatus } from "@/lib/generated/prisma/enums";
import { updateRequestStatus } from "@/app/tenant/maintenance/actions";

export function StatusSelect({ id, current }: { id: string; current: RequestStatus }) {
  const [pending, startTransition] = useTransition();

  return (
    <select
      defaultValue={current}
      aria-label="Request status"
      disabled={pending}
      onChange={(e) => {
        const next = e.target.value as RequestStatus;
        startTransition(() => updateRequestStatus(id, next));
      }}
      className="input input-sm w-auto disabled:opacity-60"
    >
      <option value="OPEN">Open</option>
      <option value="IN_PROGRESS">In progress</option>
      <option value="RESOLVED">Resolved</option>
    </select>
  );
}
