import { Nav } from "@/components/nav";
import { requireAdmin } from "@/lib/authz";
import { maintenanceOn } from "@/lib/maintenance";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAdmin();

  return (
    <>
      <Nav
        title="PropManager"
        roleLabel="Administrator"
        userName={session.user.name}
        links={[
          { href: "/admin", label: "Accounts" },
          { href: "/admin/companies", label: "Companies" },
          { href: "/admin/properties", label: "Properties" },
          { href: "/admin/history", label: "History" },
          { href: "/admin/security", label: "Security" },
        ]}
      />
      {maintenanceOn() && (
        <p role="status" className="border-b border-line bg-warning-soft px-4 py-2 text-center text-sm text-warning">
          Maintenance mode is on. Only admins can use the site.
        </p>
      )}
      {children}
    </>
  );
}
