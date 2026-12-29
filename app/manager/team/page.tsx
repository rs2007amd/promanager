import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { Team } from "@/components/team";
import { requireCompany } from "@/lib/authz";
import { isReadOnly } from "@/lib/plans";
import { getTeam } from "@/lib/team";

export const metadata: Metadata = { title: "Team" };

export default async function TeamPage() {
  const { user, company, isOwner } = await requireCompany();
  const team = isOwner ? await getTeam(user.id, company.id) : null;
  if (!team) notFound();

  return (
    <main className="page">
      <PageHeader title="Team" description={`The managers of ${company.name}. As the owner you always have all of its properties.`} />
      <Team team={team} readOnly={await isReadOnly(company.id)} />
    </main>
  );
}
