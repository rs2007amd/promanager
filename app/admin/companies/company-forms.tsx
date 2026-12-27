"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";
import { submitWithoutReset } from "../accounts/submit-without-reset";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

export function AddCompanyForm({ action }: { action: Action }) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="space-y-4">
      <FormField label="Company name" name="name" defaultValue={state.values?.name} errors={state.fieldErrors?.name} />
      <FormMessage error={state.error} success={state.message} />
      <SubmitButton pending={pending} label="Add company" />
    </form>
  );
}

export function CompanyForm({
  action,
  id,
  name,
  ownerId,
  owners,
}: {
  action: Action;
  id: string;
  name: string;
  ownerId: string;
  owners: { id: string; label: string }[];
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} onSubmit={submitWithoutReset(formAction)} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor={`name-${id}`} className="label">
            Name
          </label>
          <input id={`name-${id}`} name="name" defaultValue={name} required maxLength={100} className="input" />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`owner-${id}`} className="label">
            Owner
          </label>
          <select id={`owner-${id}`} name="ownerId" defaultValue={ownerId} className="input">
            <option value="">Not recorded</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <FormMessage error={state.error} success={state.ok ? "Saved." : undefined} />
      <SubmitButton pending={pending} label="Save" className="btn btn-secondary btn-sm" />
    </form>
  );
}
