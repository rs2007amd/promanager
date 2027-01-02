import Link from "next/link";
import { ImageIcon, WrenchIcon } from "@/components/icons";
import { LocalTime } from "@/components/local-time";
import { PageHeader } from "@/components/page-header";
import { Badge, StatusBadge } from "@/components/status-badge";
import { requireManagerFilters } from "@/lib/authz";
import { getJobs } from "@/lib/jobs";
import { prisma } from "@/lib/prisma";
import { formatVisit, jobStatus, visitOf } from "@/lib/visits";

export default async function ManagerMaintenance() {
  const mine = await requireManagerFilters();

  const requests = await prisma.maintenanceRequest.findMany({
    where: mine.request,
    orderBy: { createdAt: "desc" },
    include: {
      tenant: { include: { user: { select: { name: true } } } },
      unit: { include: { property: { select: { name: true } } } },
    },
  });
  const jobs = await getJobs(requests.map((r) => r.id));
  const open = requests.filter((r) => r.status !== "RESOLVED").length;

  return (
    <main className="page">
      <PageHeader
        title="Maintenance requests"
        description={`${open} open · ${requests.length - open} completed`}
      />
      {requests.length === 0 ? (
        <div className="empty">
          <span className="grid size-10 place-items-center rounded-full bg-brand-soft text-brand">
            <WrenchIcon className="size-5" />
          </span>
          <p className="font-medium text-foreground">No requests yet</p>
          <p>Requests that tenants submit will appear here.</p>
        </div>
      ) : (
        <div className="table-wrap table-cards">
          <table className="table">
            <thead>
              <tr>
                <th>Request</th>
                <th>Tenant</th>
                <th>Property / Unit</th>
                <th>Handled by</th>
                <th>Photo</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => {
                const job = jobs.get(r.id);
                const status = jobStatus(r.status, job);
                const visit = visitOf(job);
                return (
                <tr key={r.id} className="align-top">
                  <td className="max-w-sm">
                    <Link href={`/manager/maintenance/${r.id}`} className="font-medium hover:text-brand">
                      {r.title}
                    </Link>
                    <div className="mt-1 line-clamp-2 text-muted">{r.description}</div>
                    <div className="mt-1 text-xs text-muted">
                      <LocalTime date={r.createdAt} dayOnly />
                    </div>
                  </td>
                  <td data-label="Tenant">{r.tenant.user.name}</td>
                  <td data-label="Property / Unit" className="text-muted">
                    {r.unit.property.name}, {r.unit.unitNumber}
                  </td>
                  <td data-label="Handled by">
                    {status === "OPEN" || (status === "COMPLETED" && !job) ? <span className="text-muted">—</span> : job?.contractor?.name ?? "In-house"}
                    {visit && <div className="mt-1 text-xs text-muted">{formatVisit(visit)}</div>}
                    {status === "SCHEDULED" && job?.contractor && <div className="text-xs text-muted">{job.confirmedAt ? "Confirmed" : "Not confirmed yet"}</div>}
                  </td>
                  <td data-label="Photo">
                    {r.photoUrl ? (
                      <a
                        href={`/api/photos/${r.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 link"
                      >
                        <ImageIcon className="size-3.5" /> View
                      </a>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td data-label="Status">
                    <div className="flex flex-col items-end gap-1.5 md:items-start">
                      <StatusBadge status={status} />
                      {status === "COMPLETED" && job?.doneAt && job.cost === null && <Badge tone="warning">Cost needed</Badge>}
                    </div>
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
