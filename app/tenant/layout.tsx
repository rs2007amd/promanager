import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Nav } from "@/components/nav";
import { getTenantCompany } from "@/lib/company-status";

export default async function TenantLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session || session.user.role !== "TENANT") redirect("/login");
  const company = await getTenantCompany(session.user.id);

  return (
    <>
      <Nav
        title="PropManager"
        roleLabel="Tenant"
        userName={session.user.name}
        links={[
          { href: "/tenant", label: "Home" },
          { href: "/tenant/payments", label: "Payments" },
          { href: "/tenant/maintenance", label: "Maintenance" },
          { href: "/tenant/security", label: "Security" },
        ]}
      />
      {company?.disabled && (
        <p role="status" className="border-b border-line bg-warning-soft px-4 py-2 text-center text-sm text-warning">
          {company.name} isn&apos;t active here right now. You can see your lease, payments and requests, but not pay
          online or send new requests. Please contact your property manager directly.
        </p>
      )}
      {children}
    </>
  );
}
