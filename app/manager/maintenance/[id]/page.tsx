import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { AlertIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { PhoneNumber } from "@/components/phone-number";
import { PhotoLink } from "@/components/photo-link";
import { Badge, StatusBadge } from "@/components/status-badge";
import { WorkHistory } from "@/components/work-history";
import { LocalTime } from "@/components/local-time";
import { requireManagerFilters } from "@/lib/authz";
import { listContractors } from "@/lib/contractors";
import { addressOf, getRemovedPhotos } from "@/lib/jobs";
import { prisma } from "@/lib/prisma";
import { guessTrade, trades } from "@/lib/trades";
import { formatVisit, insuranceWarning, jobStatus, toDateInput, toTimeInput, visitOf } from "@/lib/visits";
import { assignRequest, completeRequest, deleteJobPhoto, reopenRequest, sendLinkAgain } from "../actions";
import { AssignForm } from "./assign-form";
import { CompleteForm } from "./complete-form";
import { FindNearby } from "./find-nearby";

export const metadata: Metadata = { title: "Maintenance request" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ contractor?: string | string[] }> };

export default async function RequestPage({ params, searchParams }: Props) {
  const mine = await requireManagerFilters();
  const { id } = await params;
  const { contractor: justAdded } = await searchParams;
  const [request, contractors] = await Promise.all([
    prisma.maintenanceRequest.findFirst({
      where: { AND: [mine.request, { id }] },
      include: {
        tenant: { include: { user: { select: { name: true, email: true } } } },
        unit: { include: { property: true } },
        job: { include: { contractor: true } },
        jobPhotos: { orderBy: { createdAt: "asc" } },
        workEvents: { orderBy: { createdAt: "desc" } },
      },
    }),
    listContractors(mine.companyId),
  ]);
  if (!request) notFound();
  const removedPhotos = await getRemovedPhotos(mine, { requestId: id });

  const { job, unit, tenant } = request;
  const contractor = job?.contractor;
  const status = jobStatus(request.status, job);
  const completed = status === "COMPLETED";
  const visit = visitOf(job);
  const today = toDateInput(new Date());
  const guess = guessTrade(request.title, request.description);
  const notes = request.workEvents.filter((e) => e.action === "NOTE_ADDED").reverse();
  const insurance = contractor?.insuranceExpiresAt ? toDateInput(contractor.insuranceExpiresAt) : null;
  const warning = !completed && insuranceWarning(insurance, today, visit ? toDateInput(visit.date) : undefined);
  const linkWorks = !!job?.linkHash && !!job.linkExpiresAt && job.linkExpiresAt > new Date();

  // The likely trade first
  const choices = contractors
    .sort((a, b) => Number(b.trade === guess) - Number(a.trade === guess))
    .map((c) => ({ id: c.id, label: `${c.name} (${trades[c.trade]})${c.email ? "" : ", no email"}`, insurance: c.insuranceExpiresAt && toDateInput(c.insuranceExpiresAt) }));
  const savedWho = status === "OPEN" ? "none" : contractor?.id ?? "team";
  const saved = {
    who: choices.some((c) => c.id === justAdded) ? (justAdded as string) : savedWho,
    date: visit ? toDateInput(visit.date) : "",
    start: visit ? toTimeInput(visit.start) : "",
    end: visit ? toTimeInput(visit.end) : "",
  };

  return (
    <main className="page">
      <PageHeader
        title={request.title}
        description={`${unit.property.name}, Unit ${unit.unitNumber} · Sent ${request.createdAt.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" })}`}
        back={{ href: "/manager/maintenance", label: "All requests" }}
        badge={
          <>
            <StatusBadge status={status} />
            {completed && job?.doneAt && job.cost === null && <Badge tone="warning">Cost needed</Badge>}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-5">
        <div className="space-y-8 lg:col-span-3">
          <section className="card space-y-4">
            <h2 className="section-title">Request</h2>
            <p className="text-sm break-words whitespace-pre-line">{request.description}</p>
            {request.photoUrl && (
              <div className="max-w-48">
                <PhotoLink src={`/api/photos/${request.id}`} alt="Photo from the tenant" />
              </div>
            )}
            <dl className="grid grid-cols-1 gap-3 border-t border-line pt-4 text-sm sm:grid-cols-2">
              <Fact label="Tenant">
                {tenant.user.name}
                <br />
                <span className="text-muted">
                  {tenant.phone ? <PhoneNumber value={tenant.phone} flag /> : "No phone number"} · {tenant.user.email}
                </span>
              </Fact>
              <Fact label="Address">{addressOf(unit.property)}</Fact>
            </dl>
          </section>

          {(notes.length > 0 || request.jobPhotos.length > 0) && (
            <section className="card space-y-4">
              <h2 className="section-title">From the contractor</h2>
              {notes.map((n) => (
                <div key={n.id} className="text-sm">
                  <p className="break-words whitespace-pre-line">{n.detail}</p>
                  <p className="text-xs text-muted">{n.actorName}</p>
                </div>
              ))}
              {request.jobPhotos.length > 0 && (
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {request.jobPhotos.map((p, i) => (
                    <li key={p.id} className="space-y-2">
                      <PhotoLink src={`/api/job-photos/${p.id}`} alt={`Photo ${i + 1} from the contractor`} />
                      <ActionButton
                        action={deleteJobPhoto.bind(null, p.id)}
                        label="Remove"
                        variant="danger"
                        confirmMessage="Are you sure you want to remove this photo? The company's owner can still see it."
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {removedPhotos.length > 0 && (
            <section className="card space-y-4">
              <div>
                <h2 className="section-title">Removed photos</h2>
                <p className="text-xs text-muted">Only you, as the company&apos;s owner, can see these.</p>
              </div>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {removedPhotos.map((p, i) => (
                  <li key={p.id} className="space-y-2">
                    <PhotoLink src={`/api/job-photos/${p.id}`} alt={`Removed photo ${i + 1}`} />
                    <p className="text-xs break-words text-muted">
                      Removed by {p.removedByName}, <LocalTime date={p.removedAt} />
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="space-y-4">
            <h2 className="section-title">History</h2>
            <WorkHistory events={request.workEvents} />
          </section>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <section className="card space-y-4">
            <h2 className="section-title">{completed ? "Handled by" : "Assignment"}</h2>
            {status !== "OPEN" && (
              <div className="space-y-2 text-sm">
                {contractor ? (
                  <p>
                    <Link href={`/manager/contractors/${contractor.id}`} className="link">
                      {contractor.name}
                    </Link>
                    , {trades[contractor.trade]}
                    <br />
                    <span className="text-muted">
                      <PhoneNumber value={contractor.phone} flag={!contractor.removedAt} />
                      {contractor.email && ` · ${contractor.email}`}
                    </span>
                  </p>
                ) : (
                  <p>{completed && !job ? "Not recorded" : "Handled in-house"}</p>
                )}
                {visit && <p>{formatVisit(visit)}</p>}
                {contractor && visit && <Badge tone={job?.confirmedAt || completed ? "success" : "warning"}>{job?.confirmedAt ? "Confirmed by the contractor" : completed ? "Completed" : "Not confirmed yet"}</Badge>}
                {warning && (
                  <p className="alert border-warning/30 bg-warning-soft text-warning">
                    <AlertIcon className="mt-0.5 size-4 shrink-0" />
                    {warning}
                  </p>
                )}
              </div>
            )}
            {!completed && <AssignForm action={assignRequest.bind(null, id)} contractors={choices} saved={saved} today={today} />}
            {!completed && contractor?.email && (
              <div className="space-y-2 border-t border-line pt-4">
                <p className="text-xs text-muted">
                  {linkWorks ? `Their link works until ${job!.linkExpiresAt!.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" })}. Sending it again ends the earlier one.` : "They have no working link right now."}
                </p>
                <ActionButton action={sendLinkAgain.bind(null, id)} label="Send link again" />
              </div>
            )}
          </section>

          {!completed && <FindNearby requestId={id} address={addressOf(unit.property)} guess={guess} known={contractors.map((c) => c.trade)} />}

          <section className="card space-y-4">
            <h2 className="section-title">{completed ? "Cost" : "Complete"}</h2>
            <CompleteForm action={completeRequest.bind(null, id)} cost={job?.cost?.toFixed(2) ?? ""} completed={completed} />
            {completed && (
              <div className="border-t border-line pt-4">
                <ActionButton
                  action={reopenRequest.bind(null, id)}
                  label="Reopen request"
                  confirmMessage="Reopen this request? It goes back to Open, and someone has to be assigned again. Cost, notes and photos stay."
                />
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}
