import { LockedForm } from "@/components/locked";
import { PageHeader } from "@/components/page-header";
import { requireManagerFilters } from "@/lib/authz";
import { isReadOnly } from "@/lib/plans";
import { createTenant } from "../actions";
import { AddTenantForm } from "./add-tenant-form";

export default async function NewTenantPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { companyId } = await requireManagerFilters();
  const forLease = (await searchParams).next === "lease";

  return (
    <main className="page-narrow">
      <PageHeader
        title="Add tenant"
        description={forLease ? "Then you go back to the new lease, with this tenant chosen." : undefined}
        back={forLease ? { href: "/manager/leases/new", label: "New lease" } : { href: "/manager/tenants", label: "All tenants" }}
      />
      <div className="card">
        <LockedForm locked={await isReadOnly(companyId)}>
          <AddTenantForm action={createTenant} forLease={forLease} />
        </LockedForm>
      </div>
    </main>
  );
}
