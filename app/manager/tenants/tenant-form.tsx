"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { PhoneField } from "@/components/phone-field";
import type { FormState } from "@/lib/form-state";

export function TenantForm({
  action,
  defaults,
  submitLabel,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  defaults?: Record<string, string>;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const value = (name: string) => state.values?.[name] ?? defaults?.[name];
  const errors = (name: string) => state.fieldErrors?.[name];

  return (
    <form action={formAction} className="space-y-5">
      <FormField label="Full name" name="name" defaultValue={value("name")} errors={errors("name")} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField label="Email" name="email" type="email" defaultValue={value("email")} errors={errors("email")} />
        <PhoneField saved={defaults?.phone} typed={state.values?.phone} errors={errors("phone")} required={false} />
      </div>
      <FormMessage
        error={state.error}
        success={state.message ?? (state.ok ? "Saved." : undefined)}
      />
      <div className="flex justify-end border-t border-line pt-5">
        <SubmitButton pending={pending} label={submitLabel} />
      </div>
    </form>
  );
}
