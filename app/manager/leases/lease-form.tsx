"use client";

import Link from "next/link";
import { useActionState } from "react";
import { FormField } from "@/components/form-field";
import { FormMessage, SubmitButton } from "@/components/form-status";
import type { FormState } from "@/lib/form-state";

type Option = { value: string; label: string };

export function LeaseForm({
  action,
  tenants,
  tenantId,
  units,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  tenants: Option[];
  tenantId?: string; // chosen from the start
  units: Option[];
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const value = (name: string) => state.values?.[name];
  const errors = (name: string) => state.fieldErrors?.[name];

  return (
    <form action={formAction} className="space-y-5">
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
      <div className="flex justify-end border-t border-line pt-5">
        <SubmitButton pending={pending} label="Create lease" pendingLabel="Creating..." />
      </div>
    </form>
  );
}
