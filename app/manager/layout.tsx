import { Nav } from "@/components/nav";
import { requireManager } from "@/lib/authz";

export default async function ManagerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireManager();

  return (
    <>
      <Nav
        title="PropManager"
        roleLabel="Property manager"
        userName={session.user.name}
        links={[
          { href: "/manager", label: "Dashboard" },
          { href: "/manager/properties", label: "Properties" },
          { href: "/manager/tenants", label: "Tenants" },
          { href: "/manager/leases", label: "Leases" },
          { href: "/manager/maintenance", label: "Maintenance" },
          { href: "/manager/security", label: "Security" },
        ]}
      />
      {children}
    </>
  );
}
