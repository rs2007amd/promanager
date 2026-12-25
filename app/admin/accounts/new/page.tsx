import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { requireAdmin } from "@/lib/authz";
import { addManager } from "../actions";
import { AddManagerForm } from "./add-manager-form";

export const metadata: Metadata = { title: "Add manager" };

export default async function NewManagerPage() {
  await requireAdmin();

  return (
    <main className="page-narrow">
      <PageHeader
        title="Add manager"
        description="Managers can see and change every property, tenant, lease and payment. They set up two-step login when they first sign in, so ask them to do that right away."
        back={{ href: "/admin", label: "All accounts" }}
      />
      <div className="card">
        <AddManagerForm action={addManager} />
      </div>
    </main>
  );
}
