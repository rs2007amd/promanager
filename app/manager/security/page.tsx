import type { Metadata } from "next";
import { requireManager } from "@/lib/authz";
import { SecuritySettings } from "./security-settings";

export const metadata: Metadata = { title: "Security" };

export default async function SecurityPage() {
  const { user } = await requireManager();
  return <SecuritySettings userId={user.id} email={user.email ?? ""} />;
}
