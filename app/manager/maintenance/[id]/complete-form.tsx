"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";

export function CompleteForm({ action, cost, completed }: { action: (prev: FormState, formData: FormData) => Promise<FormState>; cost: string; completed: boolean }) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-4">
      <FormField
        label="Job cost in dollars"
        name="cost"
        required={completed}
        defaultValue={state.values?.cost ?? cost}
        errors={state.fieldErrors?.cost}
        hint={completed ? "Only managers see this." : "Only managers see this. You can add it later."}
      />
      <FormMessage error={state.error} success={state.message} />
      <SubmitButton pending={pending} label={completed ? "Save cost" : "Mark as completed"} className={completed ? "btn btn-secondary" : "btn btn-primary"} />
    </form>
  );
}
