import { PageHeader } from "@/components/page-header";
import { requireManager } from "@/lib/authz";
import { createTenant } from "../actions";
import { TenantForm } from "../tenant-form";

export default async function NewTenantPage() {
  await requireManager();

  return (
    <main className="page-narrow">
      <PageHeader
        title="Add tenant"
        description="A login is created with a temporary password, shown once after you save."
        back={{ href: "/manager/tenants", label: "All tenants" }}
      />
      <div className="card">
        <TenantForm action={createTenant} submitLabel="Create tenant" />
      </div>
    </main>
  );
}
