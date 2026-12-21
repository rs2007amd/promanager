"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";
import { PAYMENT_METHODS } from "@/lib/validation/tenant-lease";

export function MarkPaidForm({
  action,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <select name="method" defaultValue="check" aria-label="Payment method" className="input input-sm w-auto">
        {PAYMENT_METHODS.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
      <SubmitButton pending={pending} label="Mark paid" className="btn btn-secondary btn-sm" />
      {state.error && <span className="field-error">{state.error}</span>}
    </form>
  );
}
