import type { Metadata } from "next";
import { requireAdmin } from "@/lib/authz";
import { SecuritySettings } from "@/app/manager/security/security-settings";

export const metadata: Metadata = { title: "Security" };

export default async function SecurityPage() {
  const { user } = await requireAdmin();
  return <SecuritySettings userId={user.id} email={user.email ?? ""} />;
}
