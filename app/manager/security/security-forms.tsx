"use client";

import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { RecoveryCodes } from "@/components/recovery-codes";
import { changePhone, makeRecoveryCodes } from "./actions";

export function RecoveryCodesForm() {
  const [state, action, pending] = useActionState(makeRecoveryCodes, {});
  if (state.recoveryCodes) return <RecoveryCodes codes={state.recoveryCodes} />;

  return (
    <form action={action} aria-label="Make new recovery codes" className="space-y-4">
      <FormField label="Code from your app" name="code" placeholder="123456" />
      <FormMessage error={state.error} />
      <SubmitButton pending={pending} label="Make new codes" pendingLabel="Checking..." className="btn btn-secondary" />
    </form>
  );
}

export function ChangePhoneForm() {
  const [state, action, pending] = useActionState(changePhone, {});

  return (
    <form action={action} aria-label="Change phone" className="space-y-4">
      <FormField label="Code from your app, or a recovery code" name="code" placeholder="123456" />
      <FormMessage error={state.error} />
      <SubmitButton pending={pending} label="Disconnect and sign out" pendingLabel="Checking..." className="btn btn-danger" />
    </form>
  );
}
