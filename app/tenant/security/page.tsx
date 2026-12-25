import type { Metadata } from "next";
import { auth } from "@/auth";
import { ChangePasswordCard } from "@/components/change-password-card";
import { PageHeader } from "@/components/page-header";
import { MIN_PASSWORD_LENGTH } from "@/lib/change-password";

export const metadata: Metadata = { title: "Security" };

export default async function TenantSecurityPage() {
  const session = await auth();
  if (!session) return null;

  return (
    <main className="page-narrow">
      <PageHeader title="Security" description="Change the password you sign in with." />
      <ChangePasswordCard email={session.user.email ?? ""} minLength={MIN_PASSWORD_LENGTH} />
    </main>
  );
}
