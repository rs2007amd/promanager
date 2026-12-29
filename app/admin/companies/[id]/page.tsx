import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { Team } from "@/components/team";
import { requireAdmin } from "@/lib/authz";
import { isReadOnly } from "@/lib/plans";
import { getTeam } from "@/lib/team";

export const metadata: Metadata = { title: "Company team" };

export default async function CompanyTeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireAdmin();
  const team = await getTeam(user.id, (await params).id);
  if (!team) notFound();

  return (
    <main className="page">
      <PageHeader
        title={team.company.name}
        description="Its managers and invitations. What you do here is kept in the history."
        back={{ href: "/admin/companies", label: "All companies" }}
      />
      <Team team={team} readOnly={await isReadOnly(team.company.id)} />
    </main>
  );
}
