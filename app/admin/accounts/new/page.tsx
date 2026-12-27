import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { requireAdmin } from "@/lib/authz";
import { getDisabledCompanies } from "@/lib/company-status";
import { prisma } from "@/lib/prisma";
import { addManager } from "../actions";
import { AddManagerForm } from "./add-manager-form";

export const metadata: Metadata = { title: "Add manager" };

export default async function NewManagerPage() {
  await requireAdmin();
  const disabled = await getDisabledCompanies();
  const all = await prisma.company.findMany({
    select: { id: true, name: true, properties: { select: { id: true, name: true }, orderBy: { name: "asc" } } },
    orderBy: { name: "asc" },
  });
  const companies = all.filter((c) => !disabled.has(c.id));

  return (
    <main className="page-narrow">
      <PageHeader
        title="Add manager"
        description="Managers can see and change the tenants, leases, payments and repairs at their company's properties. They set up two-step login when they first sign in, so ask them to do that right away."
        back={{ href: "/admin", label: "All accounts" }}
      />
      <div className="card">
        {companies.length === 0 ? (
          <p className="text-sm text-muted">
            Every manager belongs to a company.{" "}
            <Link href="/admin/companies" className="link">
              Add or enable a company first
            </Link>
            .
          </p>
        ) : (
          <AddManagerForm action={addManager} companies={companies} />
        )}
      </div>
    </main>
  );
}
