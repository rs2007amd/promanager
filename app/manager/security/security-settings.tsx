import { ChangePasswordCard } from "@/components/change-password-card";
import { PageHeader } from "@/components/page-header";
import { MIN_PASSWORD_LENGTH } from "@/lib/change-password";
import { prisma } from "@/lib/prisma";
import { ChangePhoneForm, RecoveryCodesForm } from "./security-forms";

// The same for admins and managers
export async function SecuritySettings({ userId, email }: { userId: string; email: string }) {
  const left = await prisma.recoveryCode.count({ where: { userId } });

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <PageHeader title="Security" description="Two-step login is on for your account." />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-4 p-5">
          <div className="space-y-1">
            <h2 className="font-semibold">Recovery codes</h2>
            <p className="text-sm text-muted">
              You have {left} unused {left === 1 ? "code" : "codes"}. Making new ones cancels the old ones.
            </p>
          </div>
          <RecoveryCodesForm />
        </section>
        <section className="card space-y-4 p-5">
          <div className="space-y-1">
            <h2 className="font-semibold">New phone</h2>
            <p className="text-sm text-muted">
              Disconnects your current authenticator app and signs you out. Sign in again straight away to connect the
              new one. If you lost the old phone, enter a recovery code.
            </p>
          </div>
          <ChangePhoneForm />
        </section>
        <ChangePasswordCard email={email} minLength={MIN_PASSWORD_LENGTH} />
      </div>
    </main>
  );
}
