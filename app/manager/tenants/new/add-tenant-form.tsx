"use client";

import { useActionState, useState } from "react";
import { submitWithoutReset } from "@/app/admin/accounts/submit-without-reset";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { PhoneField } from "@/components/phone-field";
import type { FormState } from "@/lib/form-state";

export function AddTenantForm({ action, forLease }: { action: (prev: FormState, formData: FormData) => Promise<FormState>; forLease: boolean }) {
  const [without, setWithout] = useState(false);
  // Goes up after each tenant, which empties the form for the next one
  const [added, setAdded] = useState(0);
  const [state, formAction, pending] = useActionState(async (prev: FormState, formData: FormData) => {
    const next = await action(prev, formData);
    if (next?.ok) setAdded((n) => n + 1);
    return next;
  }, {});
  const errors = (name: string) => state?.fieldErrors?.[name];

  return (
    <form action={formAction} onSubmit={submitWithoutReset(formAction)} aria-label="Add a tenant" className="space-y-5">
      <fieldset className="space-y-3">
        <legend className="sr-only">How to add them</legend>
        {[
          { value: "invite", on: !without, title: "Invite by email", text: "They get a link to set up their own account. You can add a lease and charges right away." },
          { value: "without", on: without, title: "Add without inviting", text: "For someone without an email address. They can't sign in, and you record their payments yourself. You can invite them later." },
        ].map((o) => (
          <label key={o.value} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-4 text-sm has-checked:border-brand has-checked:bg-brand-soft">
            <input type="radio" name="how" value={o.value} checked={o.on} onChange={() => setWithout(o.value === "without")} className="mt-0.5 size-4 shrink-0 accent-brand" />
            <span>
              <span className="block font-medium">{o.title}</span>
              <span className="text-muted">{o.text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {forLease && <input type="hidden" name="next" value="lease" />}
      <div key={added} className="space-y-5">
        {!without && <FormField label="Email" name="email" type="email" autoComplete="off" errors={errors("email")} />}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Full name" name="name" autoComplete="off" required={without} errors={errors("name")} />
          <PhoneField errors={errors("phone")} required={false} />
        </div>
      </div>
      <FormMessage error={state?.error} success={state?.message} />
      <div className="flex justify-end border-t border-line pt-5">
        <SubmitButton pending={pending} label={without ? "Add tenant" : "Send invitation"} pendingLabel={without ? "Adding..." : "Sending..."} />
      </div>
    </form>
  );
}
