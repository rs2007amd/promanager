import { Nav } from "@/components/nav";
import { requireAdmin } from "@/lib/authz";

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
          { href: "/admin/properties", label: "Properties" },
          { href: "/admin/history", label: "History" },
          { href: "/admin/security", label: "Security" },
        ]}
      />
      {children}
    </>
  );
}
