import { PageHeader } from "@/components/page-header";
import { requireManager } from "@/lib/authz";
import { createProperty } from "../actions";
import { PropertyForm } from "../property-form";

export default async function NewPropertyPage() {
  await requireManager();

  return (
    <main className="page-narrow">
      <PageHeader
        title="Add property"
        description="You can add units once the property is created."
        back={{ href: "/manager/properties", label: "All properties" }}
      />
      <div className="card">
        <PropertyForm action={createProperty} submitLabel="Create property" />
      </div>
    </main>
  );
}
