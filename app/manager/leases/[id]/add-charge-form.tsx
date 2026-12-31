"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";

export function AddChargeForm({ action }: { action: (prev: FormState, formData: FormData) => Promise<FormState> }) {
  const [state, formAction, pending] = useActionState(action, {});
  const field = (name: string) => ({ name, defaultValue: state.values?.[name], errors: state.fieldErrors?.[name] });

  return (
    <form action={formAction} className="space-y-4">
      <FormField label="Description" {...field("description")} placeholder="Lock change" hint="The tenant sees this." />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField label="Amount ($)" type="number" step="0.01" {...field("amount")} />
        <FormField label="Due date" type="date" {...field("dueDate")} />
      </div>
      <FormMessage error={state.error} success={state.message} />
      <div className="flex justify-end">
        <SubmitButton pending={pending} label="Add charge" />
      </div>
    </form>
  );
}
