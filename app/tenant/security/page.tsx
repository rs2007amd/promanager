import type { Metadata } from "next";
import { ChangePasswordCard } from "@/components/change-password-card";
import { PageHeader } from "@/components/page-header";
import { OptionalTwoStep } from "@/components/two-step-forms";
import { TwoStepSettings } from "@/components/two-step-settings";
import { requireTenant } from "@/lib/authz";
import { MIN_PASSWORD_LENGTH } from "@/lib/change-password";
import { hasTwoStep } from "@/lib/two-step";

export const metadata: Metadata = { title: "Security" };

export default async function TenantSecurityPage() {
  const { user } = await requireTenant();
  const on = await hasTwoStep(user.id);

  return (
    <main className="page-narrow">
      <PageHeader title="Security" description="Your password and two-step login." />
      <OptionalTwoStep on={on}>{on && <TwoStepSettings userId={user.id} required={false} />}</OptionalTwoStep>
      <ChangePasswordCard email={user.email ?? ""} minLength={MIN_PASSWORD_LENGTH} />
    </main>
  );
}
