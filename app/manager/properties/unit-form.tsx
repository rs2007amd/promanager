"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { UpgradePrompt } from "@/components/upgrade-prompt";
import type { FormState } from "@/lib/form-state";

export function UnitForm({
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
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <FormField label="Unit number" name="unitNumber" placeholder="1A" defaultValue={value("unitNumber")} errors={errors("unitNumber")} />
        <FormField label="Bedrooms" name="bedrooms" type="number" step="1" defaultValue={value("bedrooms")} errors={errors("bedrooms")} />
        <FormField label="Bathrooms" name="bathrooms" type="number" step="0.5" defaultValue={value("bathrooms")} errors={errors("bathrooms")} />
        <FormField label="Monthly rent ($)" name="monthlyRent" type="number" step="0.01" defaultValue={value("monthlyRent")} errors={errors("monthlyRent")} />
      </div>
      {state.upgrade && <UpgradePrompt {...state.upgrade} />}
      <FormMessage error={state.error} success={state.ok ? (defaults ? "Saved." : "Unit added.") : undefined} />
      <div className="flex justify-end">
        <SubmitButton pending={pending} label={submitLabel} />
      </div>
    </form>
  );
}
