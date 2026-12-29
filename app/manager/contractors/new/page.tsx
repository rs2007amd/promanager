import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { requireManager } from "@/lib/authz";
import { isTrade } from "@/lib/trades";
import { createContractor } from "../actions";
import { ContractorForm } from "../contractor-form";

export const metadata: Metadata = { title: "Add contractor" };

export default async function NewContractorPage({ searchParams }: { searchParams: Promise<{ trade?: string | string[]; request?: string | string[] }> }) {
  await requireManager();
  const { trade, request } = await searchParams;
  const requestId = typeof request === "string" && /^\w+$/.test(request) ? request : null;

  return (
    <main className="page-narrow">
      <PageHeader
        title="Add contractor"
        description={requestId ? "After saving, you go back to the request to assign it." : undefined}
        back={requestId ? { href: `/manager/maintenance/${requestId}`, label: "Back to the request" } : { href: "/manager/contractors", label: "All contractors" }}
      />
      <div className="card">
        <ContractorForm action={createContractor.bind(null, requestId)} defaults={{ trade: isTrade(trade) ? trade : "GENERAL_MAINTENANCE" }} submitLabel="Add contractor" />
      </div>
    </main>
  );
}
