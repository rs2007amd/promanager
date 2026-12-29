"use client";

import { useActionState, useState } from "react";
import { submitWithoutReset } from "@/app/admin/accounts/submit-without-reset";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { AlertIcon } from "@/components/icons";
import type { FormState } from "@/lib/form-state";
import { insuranceWarning } from "@/lib/visits";

type Choice = { id: string; label: string; insurance: string | null };
type Values = { who: string; date: string; start: string; end: string };

export function AssignForm({ action, contractors, saved, today }: { action: (prev: FormState, formData: FormData) => Promise<FormState>; contractors: Choice[]; saved: Values; today: string }) {
  const [state, formAction, pending] = useActionState(action, {});
  const [values, setValues] = useState(saved);
  const set = (name: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setValues({ ...values, [name]: e.target.value });
  const chosen = contractors.find((c) => c.id === values.who);
  const warning = chosen && insuranceWarning(chosen.insurance, today, values.date);
  const dateError = state.fieldErrors?.date?.[0];
  const timeError = state.fieldErrors?.start?.[0];
  const assigned = values.who !== "none";

  return (
    <form action={formAction} onSubmit={submitWithoutReset(formAction)} className="space-y-5">
      <div className="space-y-1.5">
        <label htmlFor="who" className="label">
          Who handles it
        </label>
        <select id="who" name="who" value={values.who} onChange={set("who")} className="input">
          <option value="none">Nobody yet</option>
          <option value="team">Handled in-house</option>
          {contractors.length > 0 && (
            <optgroup label="Contractors">
              {contractors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      {warning && (
        <p role="status" className="alert border-warning/30 bg-warning-soft text-warning">
          <AlertIcon className="mt-0.5 size-4 shrink-0" />
          {warning}. You can still assign them.
        </p>
      )}

      {assigned && (
        <fieldset className="space-y-1.5">
          <legend className="label mb-1.5">
            Visit <span className="font-normal text-muted">(optional, local time at the property)</span>
          </legend>
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2 space-y-1 text-xs text-muted">
              Date
              <input type="date" name="date" value={values.date} onChange={set("date")} aria-invalid={dateError ? true : undefined} className="input" />
            </label>
            <label className="space-y-1 text-xs text-muted">
              From
              <input type="time" name="start" value={values.start} onChange={set("start")} aria-invalid={timeError ? true : undefined} className="input" />
            </label>
            <label className="space-y-1 text-xs text-muted">
              To
              <input type="time" name="end" value={values.end} onChange={set("end")} aria-invalid={timeError ? true : undefined} className="input" />
            </label>
          </div>
          {(dateError || timeError) && <p className="field-error">{dateError ?? timeError}</p>}
          {(values.date || values.start || values.end) && (
            <button type="button" onClick={() => setValues({ ...values, date: "", start: "", end: "" })} className="cursor-pointer text-xs font-medium text-brand hover:underline">
              Clear the visit
            </button>
          )}
        </fieldset>
      )}
      <FormMessage error={state.error} success={state.message} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">The tenant and the contractor are emailed about changes that concern them.</p>
        <SubmitButton pending={pending} label="Save" />
      </div>
    </form>
  );
}
