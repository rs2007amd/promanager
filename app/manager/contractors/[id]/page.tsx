import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeleteButton } from "@/components/delete-button";
import { AlertIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { WorkHistory } from "@/components/work-history";
import { requireManagerFilters } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { trades } from "@/lib/trades";
import { getCompanyPlace } from "@/lib/company-place";
import { todayAt } from "@/lib/time-zone";
import { formatVisit, insuranceWarning, jobStatus, toDateInput, visitOf } from "@/lib/visits";
import { deleteContractor, updateContractor } from "../actions";
import { ContractorForm } from "../contractor-form";

export const metadata: Metadata = { title: "Contractor" };

export default async function ContractorPage({ params }: { params: Promise<{ id: string }> }) {
  const mine = await requireManagerFilters();
  const { id } = await params;
  // Jobs and history only of properties this manager has
  const contractor = await prisma.contractor.findFirst({
    where: { id, companyId: mine.companyId },
    include: {
      jobs: { where: { request: mine.request }, include: { request: { include: { unit: { include: { property: { select: { name: true } } } } } } }, orderBy: { request: { createdAt: "desc" } } },
      events: { where: { OR: [{ requestId: null }, { request: mine.request }] }, include: { request: { select: { title: true } } }, orderBy: { createdAt: "desc" }, take: 50 },
    },
  });
  if (!contractor) notFound();
  const { removedAt } = contractor;
  const expires = contractor.insuranceExpiresAt ? toDateInput(contractor.insuranceExpiresAt) : null;
  const today = toDateInput(todayAt(await getCompanyPlace(mine.companyId)));

  return (
    <main className="page-narrow">
      <PageHeader
        title={contractor.name}
        description={removedAt ? `${trades[contractor.trade]} · Removed from your list` : trades[contractor.trade]}
        back={{ href: "/manager/contractors", label: "All contractors" }}
      />
      {!removedAt && insuranceWarning(expires, today) && (
        <p className="alert border-warning/30 bg-warning-soft text-warning">
          <AlertIcon className="mt-0.5 size-4 shrink-0" />
          Insurance expired. Ask for proof of the new one before the next job.
        </p>
      )}
      {!removedAt && (
        <section className="card space-y-4">
          <h2 className="section-title">Details</h2>
          <ContractorForm
            action={updateContractor.bind(null, id)}
            submitLabel="Save changes"
            defaults={{
              name: contractor.name,
              trade: contractor.trade,
              phone: contractor.phone,
              email: contractor.email ?? "",
              notes: contractor.notes ?? "",
              licenseNumber: contractor.licenseNumber ?? "",
              insuranceExpiresAt: expires ?? "",
            }}
          />
        </section>
      )}

      <section className="space-y-4">
        <h2 className="section-title">Jobs</h2>
        {contractor.jobs.length === 0 ? (
          <div className="empty py-10">No jobs yet.</div>
        ) : (
          <ul className="space-y-2">
            {contractor.jobs.map((job) => {
              const visit = visitOf(job);
              return (
                <li key={job.requestId}>
                  <Link href={`/manager/maintenance/${job.requestId}`} className="card flex items-center justify-between gap-4 p-4 transition hover:border-brand/40 sm:p-4">
                    <span className="min-w-0 text-sm">
                      <span className="block font-medium">{job.request.title}</span>
                      <span className="block text-muted">
                        {job.request.unit.property.name}, {job.request.unit.unitNumber}
                        {visit && ` · ${formatVisit(visit)}`}
                      </span>
                    </span>
                    <StatusBadge status={jobStatus(job.request.status, job)} />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="section-title">History</h2>
        <WorkHistory events={contractor.events} />
      </section>

      {!removedAt && (
        <section className="card-danger space-y-3">
          <h2 className="section-title">Remove contractor</h2>
          <p className="text-sm text-muted">They leave your list. Past jobs keep their name.</p>
          <DeleteButton action={deleteContractor.bind(null, id)} label="Remove contractor" confirmMessage={`Remove ${contractor.name} from your list?`} />
        </section>
      )}
    </main>
  );
}
