import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { requireAdmin } from "@/lib/authz";
import { getCompanyEvents } from "@/lib/companies";
import { prisma } from "@/lib/prisma";
import { HistoryList } from "../history-list";

export const metadata: Metadata = { title: "History" };

export default async function HistoryPage() {
  await requireAdmin();
  const [accounts, companies] = await Promise.all([
    prisma.accountEvent.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
    getCompanyEvents({}, 100),
  ]);
  const events = [...accounts, ...companies].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 100);

  return (
    <main className="page">
      <PageHeader title="History" description="The last 100 changes: managers added, invited, removed or given other properties, accounts disabled, enabled or given a two-step login reset, and companies added, renamed, given an owner, disabled or enabled, and their trials and plans." />
      <HistoryList events={events} />
    </main>
  );
}
