import { LockedForm } from "@/components/locked";
import { PageHeader } from "@/components/page-header";
import { requireManagerFilters } from "@/lib/authz";
import { isReadOnly } from "@/lib/plans";
import { createTenant } from "../actions";
import { TenantForm } from "../tenant-form";

export default async function NewTenantPage() {
  const { companyId } = await requireManagerFilters();

  return (
    <main className="page-narrow">
      <PageHeader
        title="Add tenant"
        description="A login is created with a temporary password, shown once after you save."
        back={{ href: "/manager/tenants", label: "All tenants" }}
      />
      <div className="card">
        <LockedForm locked={await isReadOnly(companyId)}>
          <TenantForm action={createTenant} submitLabel="Create tenant" />
        </LockedForm>
      </div>
    </main>
  );
}
