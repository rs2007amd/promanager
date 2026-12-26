import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { requireAdmin } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { addManager } from "../actions";
import { AddManagerForm } from "./add-manager-form";

export const metadata: Metadata = { title: "Add manager" };

export default async function NewManagerPage() {
  await requireAdmin();
  const properties = await prisma.property.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });

  return (
    <main className="page-narrow">
      <PageHeader
        title="Add manager"
        description="Managers can see and change the tenants, leases, payments and repairs at their properties. They set up two-step login when they first sign in, so ask them to do that right away."
        back={{ href: "/admin", label: "All accounts" }}
      />
      <div className="card">
        <AddManagerForm action={addManager} properties={properties} />
      </div>
    </main>
  );
}
