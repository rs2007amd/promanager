"use client";

import { useActionState, useState } from "react";
import { PropertyChoice, type PropertyOption } from "@/app/admin/accounts/property-choice";
import { submitWithoutReset } from "@/app/admin/accounts/submit-without-reset";
import type { FormState } from "@/lib/form-state";
import { FormField } from "./form-field";
import { FormMessage, SubmitButton } from "./form-status";

export function InviteForm({
  action,
  properties,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  properties: PropertyOption[];
}) {
  // Goes up after each invitation, which empties the form for the next one
  const [sent, setSent] = useState(0);
  const [state, formAction, pending] = useActionState(async (prev: FormState, formData: FormData) => {
    const next = await action(prev, formData);
    if (next.ok) setSent((n) => n + 1);
    return next;
  }, {});

  return (
    <form action={formAction} onSubmit={submitWithoutReset(formAction)} aria-label="Invite a manager" className="space-y-5">
      <div key={sent} className="space-y-5">
        <FormField label="Email" name="email" type="email" autoComplete="off" defaultValue={state.values?.email} errors={state.fieldErrors?.email} />
        <PropertyChoice properties={properties} current={[]} />
      </div>
      <FormMessage error={state.error} success={state.message} />
      <SubmitButton pending={pending} label="Send invitation" pendingLabel="Sending..." />
    </form>
  );
}
