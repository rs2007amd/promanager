"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";

// To invite a tenant who has no login, or at another address than before
export function InviteAtForm({ action, email }: { action: (prev: FormState, formData: FormData) => Promise<FormState>; email?: string }) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} aria-label="Invite this tenant" className="space-y-4">
      <FormField
        label={email ? "Another email" : "Email"}
        name="email"
        type="email"
        autoComplete="off"
        hint={email ? "The link sent before stops working." : undefined}
        defaultValue={state.values?.email}
        errors={state.fieldErrors?.email}
      />
      <FormMessage error={state.error} success={state.message} />
      <SubmitButton pending={pending} label="Send invitation" pendingLabel="Sending..." className="btn btn-secondary" />
    </form>
  );
}
