import { Nav } from "@/components/nav";
import { requireCompany } from "@/lib/authz";

export default async function ManagerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, company, isOwner } = await requireCompany();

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
          ...(isOwner ? [{ href: "/manager/team", label: "Team" }] : []),
          { href: "/manager/security", label: "Security" },
        ]}
      />
      {children}
    </>
  );
}
