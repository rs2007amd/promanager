import { Nav } from "@/components/nav";
import { PlanNotice } from "@/components/plan-notice";
import { requireCompany } from "@/lib/authz";
import { currentPlan } from "@/lib/plans";

export default async function ManagerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, company, isOwner } = await requireCompany();
  const plan = await currentPlan(company.id);

  return (
    <>
      <Nav
        title="PropManager"
        company={company.name}
        roleLabel={isOwner ? "Owner" : "Property manager"}
        userName={user.name}
        links={[
          { href: "/manager", label: "Dashboard" },
          { href: "/manager/properties", label: "Properties" },
          { href: "/manager/tenants", label: "Tenants" },
          { href: "/manager/leases", label: "Leases" },
          { href: "/manager/maintenance", label: "Maintenance" },
          { href: "/manager/contractors", label: "Contractors" },
          ...(isOwner ? [{ href: "/manager/team", label: "Team" }, { href: "/manager/billing", label: "Billing" }] : []),
          { href: "/manager/security", label: "Security" },
        ]}
      />
      <PlanNotice plan={plan} isOwner={isOwner} />
      {children}
    </>
  );
}
