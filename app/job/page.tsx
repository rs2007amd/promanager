import type { Metadata } from "next";
import { ActionButton } from "@/components/action-button";
import { LogoIcon } from "@/components/icons";
import { PhotoLink } from "@/components/photo-link";
import { Badge } from "@/components/status-badge";
import { addressOf, getOwnWork, openJob } from "@/lib/jobs";
import { photosReady } from "@/lib/photos";
import { formatVisit, visitOf } from "@/lib/visits";
import { confirm, markDone } from "./actions";
import { NoteForm, PhotoForm } from "./job-forms";

export const metadata: Metadata = {
  title: "Repair job",
  // Keep the token in this page's URL out of Referer headers and search engines
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

// For a contractor, who has no account. Opening it changes nothing, because
// some mail scanners open every link. Shows only what the job needs: no last
// name, no email address, and nothing about the lease, the rent or the cost.
export default async function JobPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  const request = await openJob(token);

  if (!request || request === "finished") {
    return (
      <Shell>
        <div className="space-y-1.5">
          <h1 className="text-3xl font-semibold tracking-tight">{request ? "This job is finished" : "Link not valid"}</h1>
          <p className="text-sm text-muted">
            {request
              ? "Thank you. The property manager has been told, and there is nothing left to do here."
              : "It has expired, or a newer one was sent. Use the link in the newest email, or ask the property manager for a new one."}
          </p>
        </div>
      </Shell>
    );
  }

  const { unit, tenant, job } = request;
  const { property } = unit;
  const visit = visitOf(job);
  const { notes, photos, photosLeft } = await getOwnWork(request);
  const photo = (id: string) => `/api/job-photos/${id}?token=${token}`;

  return (
    <Shell>
      <div className="space-y-1.5">
        <p className="text-sm text-muted">Repair job from {property.company.name}</p>
        <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">{request.title}</h1>
      </div>

      <section className="card space-y-3">
        <h2 className="section-title">Visit</h2>
        {visit ? (
          <>
            <p className="font-medium">{formatVisit(visit)}</p>
            {job.confirmedAt ? <Badge tone="success">You confirmed this visit</Badge> : <ActionButton action={confirm.bind(null, token as string)} label="Confirm visit" variant="primary" />}
            <p className="text-xs text-muted">Can&apos;t make it? Contact {property.company.name}.</p>
          </>
        ) : (
          <p className="text-sm text-muted">No time is set yet. {property.company.name} will be in touch.</p>
        )}
      </section>

      <section className="card space-y-4">
        <h2 className="section-title">Job</h2>
        <p className="text-sm break-words whitespace-pre-line">{request.description}</p>
        {request.photoUrl && (
          <div className="max-w-48">
            <PhotoLink src={photo("request")} alt="Photo of the problem" />
          </div>
        )}
        <dl className="space-y-3 border-t border-line pt-4 text-sm">
          <div>
            <dt className="text-xs text-muted">Address</dt>
            <dd>
              {addressOf(property)}, Unit {unit.unitNumber}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Tenant</dt>
            <dd>
              {tenant.user.name.trim().split(/\s+/)[0]}
              {tenant.phone ? (
                <>
                  {", "}
                  <a href={`tel:${tenant.phone}`} className="link">
                    {tenant.phone}
                  </a>
                </>
              ) : (
                <span className="text-muted"> (no phone number)</span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      <section className="card space-y-5">
        <h2 className="section-title">Notes and photos</h2>
        <p className="text-sm text-muted">{property.company.name} can see what you add here. The tenant can&apos;t.</p>
        {notes.length > 0 && (
          <ul className="space-y-2">
            {notes.map((n) => (
              <li key={n.id} className="rounded-xl bg-surface-muted p-3 text-sm break-words whitespace-pre-line">
                {n.detail}
              </li>
            ))}
          </ul>
        )}
        {photos.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {photos.map((p, i) => (
              <li key={p.id}>
                <PhotoLink src={photo(p.id)} alt={`Your photo ${i + 1}`} />
              </li>
            ))}
          </ul>
        )}
        <NoteForm token={token as string} />
        {photosReady() && <PhotoForm token={token as string} left={photosLeft} />}
      </section>

      <section className="card space-y-3">
        <h2 className="section-title">Finished?</h2>
        <p className="text-sm text-muted">Add your notes and photos first. After this, the link no longer shows the job.</p>
        <ActionButton action={markDone.bind(null, token as string)} label="Mark job as done" variant="primary" confirmMessage="Mark this job as done? You can't add notes or photos after this." />
      </section>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 space-y-6 px-4 py-10">
      <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
        <LogoIcon className="size-5" />
      </span>
      {children}
    </main>
  );
}
