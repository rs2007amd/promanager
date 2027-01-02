"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, type MouseEvent } from "react";
import { submitWithoutReset } from "@/app/admin/accounts/submit-without-reset";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";
import { clearLeaseDraft, readLeaseDraft, saveLeaseDraft } from "@/lib/lease-draft";

type Option = { value: string; label: string };

export function LeaseForm({
  userId,
  action,
  tenants,
  tenantId,
  units,
}: {
  userId: string;
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  tenants: Option[];
  tenantId?: string; // chosen from the start
  units: Option[];
}) {
  const form = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(async (prev: FormState, formData: FormData) => {
    clearLeaseDraft(userId);
    // Goes to the lease once it is saved, so an answer means it wasn't
    const next = await action(prev, formData);
    saveLeaseDraft(userId, formData);
    return next;
  }, {});

  // Only the browser has the draft, so it is filled in after the page has loaded
  useEffect(() => {
    for (const [name, value] of Object.entries(readLeaseDraft(userId))) {
      // The tenant they just invited comes first
      if (name === "tenantId" && tenantId) continue;
      const field = form.current?.elements.namedItem(name);
      if (field instanceof HTMLInputElement) field.value = value;
      // A unit can be taken by now
      if (field instanceof HTMLSelectElement && [...field.options].some((o) => o.value === value)) field.value = value;
    }
  }, [userId, tenantId]);

  function startOver(event: MouseEvent<HTMLButtonElement>) {
    clearLeaseDraft(userId);
    for (const field of event.currentTarget.form!.elements) {
      if (field instanceof HTMLInputElement) field.value = field.name === "dueDay" ? "1" : "";
      if (field instanceof HTMLSelectElement) field.value = "";
    }
  }

  const value = (name: string) => state.values?.[name];
  const errors = (name: string) => state.fieldErrors?.[name];

  return (
    <form
      ref={form}
      action={formAction}
      onSubmit={submitWithoutReset(formAction)}
      onChange={(e) => saveLeaseDraft(userId, new FormData(e.currentTarget))}
      className="space-y-5"
    >
      <div className="space-y-2">
        <FormField
          label="Tenant"
          name="tenantId"
          options={[{ value: "", label: "Choose a tenant..." }, ...tenants]}
          defaultValue={value("tenantId") ?? tenantId}
          errors={errors("tenantId")}
        />
        <p className="text-sm text-muted">
          Not in the list?{" "}
          <Link href="/manager/tenants/new?next=lease" className="link">
            Invite tenant
          </Link>
        </p>
      </div>
      <FormField
        label="Unit"
        name="unitId"
        hint="Only vacant units are listed."
        options={[{ value: "", label: "Choose a unit..." }, ...units]}
        defaultValue={value("unitId")}
        errors={errors("unitId")}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField label="Start date" name="startDate" type="date" defaultValue={value("startDate")} errors={errors("startDate")} />
        <FormField label="End date" name="endDate" type="date" defaultValue={value("endDate")} errors={errors("endDate")} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <FormField label="Monthly rent ($)" name="rentAmount" type="number" step="0.01" defaultValue={value("rentAmount")} errors={errors("rentAmount")} />
        <FormField label="Security deposit ($)" name="securityDeposit" type="number" step="0.01" defaultValue={value("securityDeposit")} errors={errors("securityDeposit")} />
        <FormField label="Rent due day" name="dueDay" type="number" step="1" hint="Between 1 and 28" defaultValue={value("dueDay") ?? "1"} errors={errors("dueDay")} />
      </div>
      <FormMessage error={state.error} />
      <div className="flex justify-end gap-3 border-t border-line pt-5">
        <button type="button" onClick={startOver} className="btn btn-secondary">
          Clear form
        </button>
        <SubmitButton pending={pending} label="Create lease" pendingLabel="Creating..." />
      </div>
    </form>
  );
}
