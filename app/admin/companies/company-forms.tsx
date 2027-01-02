"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";
import { submitWithoutReset } from "../accounts/submit-without-reset";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

export function AddCompanyForm({ action }: { action: Action }) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="space-y-4">
      <FormField label="Company name" name="name" defaultValue={state.values?.name} errors={state.fieldErrors?.name} />
      <FormMessage error={state.error} success={state.message} />
      <SubmitButton pending={pending} label="Add company" />
    </form>
  );
}

export function CompanyStatusForm({ action, id, name, disabled }: { action: Action; id: string; name: string; disabled: boolean }) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <details className="border-t border-line pt-4">
      <summary className="cursor-pointer text-sm font-medium">{disabled ? "Enable this company" : "Disable this company"}</summary>
      <form action={formAction} className="mt-3 space-y-4">
        <p className="text-sm text-muted">
          {disabled
            ? "Managers can sign in again, and tenants can pay and send requests as before. Rent charges and reminders start again, including this month's rent. Earlier months that were skipped are not charged."
            : "Its managers are signed out at once and can't sign in. Its tenants can still see their lease, payments and requests, but can't pay online or send new requests. New rent charges and reminder emails stop. Nothing is deleted, and you can enable it again."}
        </p>
        <div className="space-y-1.5">
          <label htmlFor={`reason-${id}`} className="label">
            Reason <span className="ml-1 font-normal text-muted">(optional)</span>
          </label>
          <input id={`reason-${id}`} name="reason" maxLength={200} className="input" />
          <p className="text-xs text-muted">Kept in the history</p>
        </div>
        <FormMessage error={state.error} />
        <SubmitButton
          pending={pending}
          label={`${disabled ? "Enable" : "Disable"} ${name}`}
          className={`btn ${disabled ? "btn-primary" : "btn-danger"}`}
        />
      </form>
    </details>
  );
}

export function TrialForm({ action, id, today, trialEndsAt, timeZone }: { action: Action; id: string; today: string; trialEndsAt: string; timeZone: string }) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <details className="border-t border-line pt-4">
      <summary className="cursor-pointer text-sm font-medium">Change the free trial</summary>
      <form action={formAction} className="mt-3 space-y-4">
        <div className="space-y-1.5">
          <label htmlFor={`trial-${id}`} className="label">
            Trial ends
          </label>
          <input id={`trial-${id}`} name="trialEndsAt" type="date" min={today} defaultValue={trialEndsAt} required className="input" />
          <p className="text-xs text-muted">At the start of that day in the company&apos;s time zone ({timeZone}). Today ends it now. Reminder emails are sent again for the new date.</p>
        </div>
        <FormMessage error={state.error} success={state.message} />
        <SubmitButton pending={pending} label="Save trial" className="btn btn-secondary btn-sm" />
      </form>
    </details>
  );
}

export function CompanyForm({
  action,
  id,
  name,
  ownerId,
  owners,
}: {
  action: Action;
  id: string;
  name: string;
  ownerId: string;
  owners: { id: string; label: string }[];
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} onSubmit={submitWithoutReset(formAction)} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor={`name-${id}`} className="label">
            Name
          </label>
          <input id={`name-${id}`} name="name" defaultValue={name} required maxLength={100} className="input" />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`owner-${id}`} className="label">
            Owner
          </label>
          <select id={`owner-${id}`} name="ownerId" defaultValue={ownerId} className="input">
            <option value="">Not recorded</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <FormMessage error={state.error} success={state.ok ? "Saved." : undefined} />
      <SubmitButton pending={pending} label="Save" className="btn btn-secondary btn-sm" />
    </form>
  );
}
