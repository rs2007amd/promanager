"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";
import { submitWithoutReset } from "../accounts/submit-without-reset";

export function CreatorForm({
  action,
  property,
  current,
  managers,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  property: string;
  current: string;
  managers: { id: string; label: string }[];
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} onSubmit={submitWithoutReset(formAction)} className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          name="managerId"
          defaultValue={current}
          aria-label={`Creator of ${property}`}
          className="input input-sm w-auto max-w-full"
        >
          <option value="">Not recorded</option>
          {managers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
        <SubmitButton pending={pending} label="Save" className="btn btn-secondary btn-sm" />
      </div>
      <FormMessage error={state.error} success={state.ok ? "Saved." : undefined} />
    </form>
  );
}
