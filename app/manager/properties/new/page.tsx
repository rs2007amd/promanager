import { LockedForm } from "@/components/locked";
import { PageHeader } from "@/components/page-header";
import { requireManagerFilters } from "@/lib/authz";
import { isReadOnly } from "@/lib/plans";
import { createProperty } from "../actions";
import { PropertyForm } from "../property-form";

export default async function NewPropertyPage() {
  const { companyId } = await requireManagerFilters();

  return (
    <main className="page-narrow">
      <PageHeader
        title="Add property"
        description="You can add units once the property is created."
        back={{ href: "/manager/properties", label: "All properties" }}
      />
      <div className="card">
        <LockedForm locked={await isReadOnly(companyId)}>
          <PropertyForm action={createProperty} submitLabel="Create property" />
        </LockedForm>
      </div>
    </main>
  );
}
