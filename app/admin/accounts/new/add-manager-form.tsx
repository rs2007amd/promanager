"use client";

import { useActionState, useState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";
import { PropertyChoice, type PropertyOption } from "../property-choice";
import { submitWithoutReset } from "../submit-without-reset";

export function AddManagerForm({
  action,
  properties,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  properties: PropertyOption[];
}) {
  // Goes up after each manager added, which empties the fields for the next one
  const [added, setAdded] = useState(0);
  const [state, formAction, pending] = useActionState(async (prev: FormState, formData: FormData) => {
    const next = await action(prev, formData);
    if (next.ok) setAdded((n) => n + 1);
    return next;
  }, {});

  return (
    <form action={formAction} onSubmit={submitWithoutReset(formAction)} className="space-y-5">
      <div key={added} className="space-y-5">
        <FormField label="Full name" name="name" defaultValue={state.values?.name} errors={state.fieldErrors?.name} />
        <FormField
          label="Email"
          name="email"
          type="email"
          defaultValue={state.values?.email}
          errors={state.fieldErrors?.email}
        />
        <PropertyChoice properties={properties} current={[]} />
      </div>
      <FormMessage error={state.error} success={state.message} />
      <div className="flex justify-end border-t border-line pt-5">
        <SubmitButton pending={pending} label="Add manager" />
      </div>
    </form>
  );
}
