"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";
import { PropertyChoice, type PropertyOption } from "./property-choice";
import { submitWithoutReset } from "./submit-without-reset";

export function ChangePropertiesForm({
  action,
  properties,
  current,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  properties: PropertyOption[];
  current: string[] | null;
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} onSubmit={submitWithoutReset(formAction)} className="space-y-4">
      <PropertyChoice properties={properties} current={current} />
      <FormMessage error={state.error} success={state.ok ? "Saved." : undefined} />
      <SubmitButton pending={pending} label="Save properties" />
    </form>
  );
}
