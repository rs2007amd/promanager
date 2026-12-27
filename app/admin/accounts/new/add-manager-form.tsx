"use client";

import { useActionState, useState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";
import { PropertyChoice, type PropertyOption } from "../property-choice";
import { submitWithoutReset } from "../submit-without-reset";

export function AddManagerForm({
  action,
  companies,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  companies: { id: string; name: string; properties: PropertyOption[] }[];
}) {
  // Never preselected when there are several, so nobody lands in the wrong one
  const [companyId, setCompanyId] = useState(companies.length === 1 ? companies[0].id : "");
  const company = companies.find((c) => c.id === companyId);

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
        <div className="space-y-1.5">
          <label htmlFor="field-companyId" className="label">
            Company
          </label>
          <select
            id="field-companyId"
            name="companyId"
            value={companyId}
            onChange={(e) => setCompanyId(e.target.value)}
            required
            className="input"
          >
            <option value="">Choose a company</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {state.fieldErrors?.companyId && <p className="field-error">{state.fieldErrors.companyId[0]}</p>}
          <p className="text-xs text-muted">They only see this company. It can&apos;t be changed later.</p>
        </div>
        {company && <PropertyChoice key={company.id} properties={company.properties} current={[]} />}
      </div>
      <FormMessage error={state.error} success={state.message} />
      <div className="flex justify-end border-t border-line pt-5">
        <SubmitButton pending={pending} label="Add manager" />
      </div>
    </form>
  );
}
