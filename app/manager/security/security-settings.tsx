import { ChangePasswordCard } from "@/components/change-password-card";
import { PageHeader } from "@/components/page-header";
import { TwoStepSettings } from "@/components/two-step-settings";
import { MIN_PASSWORD_LENGTH, hasPassword } from "@/lib/change-password";

// The same for admins and managers
export async function SecuritySettings({ userId, email }: { userId: string; email: string }) {
  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <PageHeader title="Security" description="Two-step login is on for your account." />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <TwoStepSettings userId={userId} required />
        <ChangePasswordCard email={email} minLength={MIN_PASSWORD_LENGTH} hasPassword={await hasPassword(userId)} />
      </div>
    </main>
  );
}
