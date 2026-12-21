"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { ImageIcon } from "@/components/icons";
import { submitMaintenanceRequest } from "./actions";

export function RequestForm() {
  const [state, action, pending] = useActionState(submitMaintenanceRequest, {});

  return (
    <form action={action} className="space-y-5">
      <div className="space-y-1.5">
        <label htmlFor="req-title" className="label">
          What&rsquo;s the problem?
        </label>
        <input id="req-title" name="title" placeholder="e.g. Kitchen sink is leaking" required className="input" />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="req-description" className="label">
          Details
        </label>
        <textarea
          id="req-description"
          name="description"
          placeholder="Describe the issue and where it is"
          required
          rows={4}
          className="input resize-y"
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="req-photo" className="label">
          Photo <span className="font-normal text-muted">(optional)</span>
        </label>
        <label
          htmlFor="req-photo"
          className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-line bg-surface-muted/40 px-4 py-3 text-sm text-muted transition hover:border-brand/50"
        >
          <ImageIcon className="size-5 shrink-0" />
          <input
            id="req-photo"
            name="photo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            className="min-w-0 flex-1 text-sm file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-brand-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-brand"
          />
        </label>
        <p className="text-xs text-muted">JPG, PNG or WebP, up to 4 MB.</p>
      </div>
      <FormMessage error={state.error} success={state.ok ? "Request sent. We'll keep you posted." : undefined} />
      <div className="flex justify-end">
        <SubmitButton pending={pending} label="Submit request" pendingLabel="Sending..." />
      </div>
    </form>
  );
}
