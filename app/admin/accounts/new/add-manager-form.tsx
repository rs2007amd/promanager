"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";

export function AddManagerForm({ action }: { action: (prev: FormState, formData: FormData) => Promise<FormState> }) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="space-y-5">
      <FormField label="Full name" name="name" defaultValue={state.values?.name} errors={state.fieldErrors?.name} />
      <FormField
        label="Email"
        name="email"
        type="email"
        defaultValue={state.values?.email}
        errors={state.fieldErrors?.email}
      />
      <FormMessage error={state.error} success={state.message} />
      <div className="flex justify-end border-t border-line pt-5">
        <SubmitButton pending={pending} label="Add manager" />
      </div>
    </form>
  );
}
