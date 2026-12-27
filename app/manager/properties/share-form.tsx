"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";

export function ShareForm({
  action,
  managers,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  // Only managers of the same company who don't have the property yet
  managers: { name: string; email: string }[];
}) {
  const [state, formAction, pending] = useActionState(action, {});

  if (managers.length === 0) {
    return (
      <>
        <FormMessage success={state.message} />
        <p className="text-sm text-muted">Every manager in your company has this property.</p>
      </>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <FormField
        label="Manager in your company"
        name="email"
        options={[{ value: "", label: "Choose a manager" }, ...managers.map((m) => ({ value: m.email, label: `${m.name} (${m.email})` }))]}
        defaultValue={state.values?.email}
        errors={state.fieldErrors?.email}
      />
      <FormMessage error={state.error} success={state.message} />
      <SubmitButton pending={pending} label="Share property" pendingLabel="Sharing..." />
    </form>
  );
}
