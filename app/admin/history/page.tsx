import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { requireAdmin } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { HistoryList } from "../history-list";

export const metadata: Metadata = { title: "History" };

export default async function HistoryPage() {
  await requireAdmin();
  const events = await prisma.accountEvent.findMany({ orderBy: { createdAt: "desc" }, take: 100 });

  return (
    <main className="page">
      <PageHeader title="History" description="The last 100 times a manager was added, their properties changed, or an account was disabled or enabled." />
      <HistoryList events={events} />
    </main>
  );
}
