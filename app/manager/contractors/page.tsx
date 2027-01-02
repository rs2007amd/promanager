import type { Metadata } from "next";
import Link from "next/link";
import { PlusIcon, WrenchIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { PhoneNumber } from "@/components/phone-number";
import { Badge } from "@/components/status-badge";
import { requireManagerFilters } from "@/lib/authz";
import { listContractors } from "@/lib/contractors";
import { trades } from "@/lib/trades";
import { getCompanyPlace } from "@/lib/company-place";
import { todayAt } from "@/lib/time-zone";
import { insuranceWarning, toDateInput } from "@/lib/visits";

export const metadata: Metadata = { title: "Contractors" };

export default async function ContractorsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const mine = await requireManagerFilters();
  const { q } = await searchParams;
  const search = typeof q === "string" ? q.slice(0, 100) : "";
  const contractors = await listContractors(mine.companyId, search);
  const today = toDateInput(todayAt(await getCompanyPlace(mine.companyId)));

  return (
    <main className="page">
      <PageHeader
        title="Contractors"
        description="People your company hires for repairs. All managers of your company share this list."
        actions={
          <Link href="/manager/contractors/new" className="btn btn-primary">
            <PlusIcon /> Add contractor
          </Link>
        }
      />

      <form role="search" className="flex max-w-md gap-2">
        <input type="search" name="q" defaultValue={search} aria-label="Search by name or trade" placeholder="Search by name or trade" className="input" />
        <button className="btn btn-secondary">Search</button>
      </form>

      {contractors.length === 0 ? (
        <div className="empty">
          <span className="grid size-10 place-items-center rounded-full bg-brand-soft text-brand">
            <WrenchIcon className="size-5" />
          </span>
          <p className="font-medium text-foreground">{search ? "No contractors match" : "No contractors yet"}</p>
          <p>{search ? "Try another name or trade." : "Add one here, or open a maintenance request to find one near the property."}</p>
        </div>
      ) : (
        <div className="table-wrap table-cards">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Trade</th>
                <th>Phone</th>
                <th>Email</th>
                <th>Insurance</th>
              </tr>
            </thead>
            <tbody>
              {contractors.map((c) => {
                const expires = c.insuranceExpiresAt;
                const warning = insuranceWarning(expires && toDateInput(expires), today);
                return (
                  <tr key={c.id}>
                    <td>
                      <Link href={`/manager/contractors/${c.id}`} className="font-medium hover:text-brand">
                        {c.name}
                      </Link>
                    </td>
                    <td data-label="Trade">{trades[c.trade]}</td>
                    <td data-label="Phone">
                      <PhoneNumber value={c.phone} flag />
                    </td>
                    <td data-label="Email" className="text-muted">{c.email ?? "—"}</td>
                    <td data-label="Insurance" className="whitespace-nowrap text-muted">
                      {warning ? <Badge tone="danger">Expired</Badge> : expires ? `Until ${expires.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" })}` : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
