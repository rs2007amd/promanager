"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { PhoneField } from "@/components/phone-field";
import type { FormState } from "@/lib/form-state";
import { tradeOptions } from "@/lib/trades";

export function ContractorForm({
  action,
  defaults,
  submitLabel,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  defaults?: Record<string, string>;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const field = (name: string) => ({ name, defaultValue: state.values?.[name] ?? defaults?.[name], errors: state.fieldErrors?.[name] });
  const notes = field("notes");

  return (
    <form action={formAction} className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField label="Name" {...field("name")} />
        {/* A select only takes a new default when it is made again */}
        <FormField key={field("trade").defaultValue} label="Trade" options={tradeOptions} {...field("trade")} />
        <PhoneField saved={defaults?.phone} typed={state.values?.phone} errors={state.fieldErrors?.phone} />
        <FormField label="Email" type="email" required={false} hint="Needed to send them a link to a job" {...field("email")} />
        <FormField label="License number" required={false} {...field("licenseNumber")} />
        <FormField label="Insurance expires" type="date" required={false} {...field("insuranceExpiresAt")} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="field-notes" className="label">
          Notes <span className="font-normal text-muted">(optional)</span>
        </label>
        <textarea id="field-notes" name="notes" rows={3} defaultValue={notes.defaultValue} aria-invalid={notes.errors ? true : undefined} className="input resize-y" />
        {notes.errors ? <p className="field-error">{notes.errors[0]}</p> : <p className="text-xs text-muted">Only your company&apos;s managers see this.</p>}
      </div>
      <FormMessage error={state.error} success={state.message} />
      <div className="flex justify-end border-t border-line pt-5">
        <SubmitButton pending={pending} label={submitLabel} />
      </div>
    </form>
  );
}
