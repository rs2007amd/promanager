import type { Prisma } from "./generated/prisma/client";
import type { WorkAction } from "./generated/prisma/enums";
import { sendEmail } from "./email";
import { getContactEmail } from "./company-contact";
import { buildContractorNews, buildJobEmail, buildVisitEmail, buildVisitOffEmail, jobUrl, type VisitNews } from "./job-email";
import { generateLoginToken, hashLoginToken, isWellFormedLoginToken } from "./login-link";
import { deletePhoto } from "./photos";
import { prisma } from "./prisma";
import { tablesMissing, type ManagerFilters } from "./property-access";
import type { Limit } from "./rate-limit";
import { formatVisit, linkExpiry, sameVisit, visitOf, visitPassed, type Visit } from "./visits";

// Who handles a maintenance request and when, and the contractor's link to it.
// Every change locks the request first, so two at once take turns.

type Tx = Prisma.TransactionClient;
export type Actor = { id: string; name: string };

export const MAX_JOB_PHOTOS = 5;
// Saving can send emails, so one request can't be used to fill a mailbox
export const JOB_MAIL_LIMIT: Limit = { name: "job-mail", max: 20, windowMinutes: 60 };
export const JOB_NOTE_LIMIT: Limit = { name: "job-note", max: 20, windowMinutes: 60 };

const jobInclude = {
  job: { include: { contractor: true } },
  tenant: { include: { user: { select: { name: true, email: true } } } },
  unit: { include: { property: { include: { company: { select: { id: true, name: true, disabled: true } } } } } },
} satisfies Prisma.MaintenanceRequestInclude;
export type JobRequest = Prisma.MaintenanceRequestGetPayload<{ include: typeof jobInclude }>;

const homeOf = (r: JobRequest) => `${r.unit.property.name}, Unit ${r.unit.unitNumber}`;
export const addressOf = (p: { address: string; city: string; state: string; zip: string }) => `${p.address}, ${p.city}, ${p.state} ${p.zip}`;
const contractorActor = (name: string) => `${name} (contractor)`;

async function lock(tx: Tx, where: Prisma.MaintenanceRequestWhereInput, id: string): Promise<JobRequest | null> {
  await tx.$queryRaw`SELECT "id" FROM "MaintenanceRequest" WHERE "id" = ${id} FOR UPDATE`;
  return tx.maintenanceRequest.findFirst({ where: { AND: [where, { id }] }, include: jobInclude });
}

type EventInput = { companyId: string; requestId?: string; contractorId?: string | null; actorId?: string; actorName: string; detail?: string };
export const recordWork = (tx: Tx, action: WorkAction, data: EventInput) => tx.workEvent.create({ data: { action, ...data } });

// One email that doesn't arrive doesn't undo what was saved
async function trySend(message: Parameters<typeof sendEmail>[0]): Promise<boolean> {
  try {
    return (await sendEmail(message)).sent;
  } catch (error) {
    console.error("An email about a repair could not be sent", error);
    return false;
  }
}

/* ---------- For managers ---------- */

// For pages. Empty in the minutes before the migration has run.
export async function getJobs(requestIds: string[]) {
  try {
    const jobs = await prisma.job.findMany({ where: { requestId: { in: requestIds } }, include: { contractor: { select: { name: true, trade: true } } } });
    return new Map(jobs.map((j) => [j.requestId, j]));
  } catch (error) {
    if (tablesMissing(error)) return new Map<string, never>();
    throw error;
  }
}

export type AssignResult =
  | { ok: false; reason: "not_found" | "no_contractor" | "completed" }
  | { ok: true; changed: boolean; tenant?: boolean; contractor?: { name: string; sent: boolean | "no_email" }; off?: { name: string; sent: boolean | "not_sent" } };
// `off` is a contractor whose visit or job was taken away. "not_sent" if there was
// no visit to cancel, it is over, or they have no email address.

// `who` is "none", "team" or a contractor's id. Emails whoever is concerned,
// and only when something changed.
export async function assignJob(mine: ManagerFilters, actor: Actor, requestId: string, who: string, visit: Visit | null, now = new Date()): Promise<AssignResult> {
  const saved = await prisma.$transaction(async (tx) => {
    const request = await lock(tx, mine.request, requestId);
    if (!request) return { reason: "not_found" as const };
    if (request.status === "RESOLVED") return { reason: "completed" as const };

    const before = request.job;
    const oldWho = request.status === "OPEN" ? "none" : before?.contractorId ?? "team";
    const oldVisit = request.status === "OPEN" ? null : visitOf(before);
    const newVisit = who === "none" ? null : visit;
    const whoChanged = who !== oldWho;
    const visitChanged = !sameVisit(oldVisit, newVisit);
    if (!whoChanged && !visitChanged) return { changed: false as const };

    let contractor = null;
    if (who !== "none" && who !== "team") {
      // Not while someone else removes them
      await tx.$queryRaw`SELECT "id" FROM "Contractor" WHERE "id" = ${who} FOR SHARE`;
      contractor = await tx.contractor.findFirst({ where: { id: who, companyId: mine.companyId, OR: [{ removedAt: null }, { id: oldWho }] } });
      if (!contractor) return { reason: "no_contractor" as const };
    }

    // Told that the visit is off, a contractor who keeps the job keeps the link too
    const keepsLink = !whoChanged && !newVisit;
    const link = contractor?.email && !keepsLink ? generateLoginToken("job") : null;
    const linkWorks = !!before?.linkExpiresAt && before.linkExpiresAt > now;
    const data = {
      contractorId: contractor?.id ?? null,
      visitDate: newVisit?.date ?? null,
      visitStart: newVisit?.start ?? null,
      visitEnd: newVisit?.end ?? null,
      confirmedAt: null,
      doneAt: null,
      ...(keepsLink ? linkWorks && { linkExpiresAt: linkExpiry(null, now) } : { linkHash: link?.tokenHash ?? null, linkExpiresAt: link ? linkExpiry(newVisit, now) : null }),
    };
    await tx.job.upsert({ where: { requestId }, create: { requestId, ...data }, update: data });
    await tx.maintenanceRequest.update({ where: { id: requestId }, data: { status: who === "none" ? "OPEN" : "IN_PROGRESS" } });

    const event = { companyId: mine.companyId, requestId, contractorId: contractor?.id, actorId: actor.id, actorName: actor.name };
    if (whoChanged) {
      if (who === "none") await recordWork(tx, "UNASSIGNED", { ...event, contractorId: before?.contractorId, detail: before?.contractor?.name });
      else await recordWork(tx, "ASSIGNED", { ...event, detail: contractor?.name ?? "Handled in-house" });
    }
    if (visitChanged) await recordWork(tx, newVisit ? "SCHEDULED" : "VISIT_CANCELLED", { ...event, detail: formatVisit((newVisit ?? oldVisit)!) });
    return { changed: true as const, request, contractor, token: link?.token, oldVisit, newVisit, sameContractor: !whoChanged, off: whoChanged || !newVisit ? before?.contractor : null };
  });
  if (saved.reason) return { ok: false, reason: saved.reason };
  if (!saved.changed) return { ok: true, changed: false };

  const { request, contractor, token, oldVisit, newVisit, sameContractor, off } = saved;
  const { company } = request.unit.property;
  const common = { company: company.name, title: request.title };
  const news: VisitNews = !newVisit ? "cancelled" : oldVisit ? "changed" : "scheduled";
  const offVisit = oldVisit && !visitPassed(oldVisit, now) ? oldVisit : null;
  const visitOff = sameContractor && !newVisit;
  const contactEmail = await getContactEmail(mine.companyId);
  const [tenant, sent, offSent] = await Promise.all([
    newVisit || oldVisit
      ? trySend({ to: request.tenant.user.email!, ...buildVisitEmail({ ...common, news, visit: (newVisit ?? oldVisit)!, who: contractor?.name, home: homeOf(request), contactEmail }) })
      : undefined,
    !contractor || visitOff ? null : (token ? trySend({ to: contractor.email!, ...buildJobEmail({ ...common, visit: newVisit, url: jobUrl(token), updated: sameContractor }) }) : ("no_email" as const)),
    !off ? null : (off.email && offVisit
      ? trySend({ to: off.email, ...buildVisitOffEmail({ company: company.name, address: addressOf(request.unit.property), visit: offVisit, stillAssigned: visitOff }) })
      : ("not_sent" as const)),
  ]);
  return {
    ok: true,
    changed: true,
    tenant,
    ...(contractor && sent !== null && { contractor: { name: contractor.name, sent } }),
    ...(off && offSent !== null && { off: { name: off.name, sent: offSent } }),
  };
}

export type ResendResult = "sent" | "failed" | "not_found" | "no_email";

// Only the hash is kept, so sending again makes a new link and ends the old one
export async function resendLink(mine: ManagerFilters, actor: Actor, requestId: string, now = new Date()): Promise<ResendResult> {
  const saved = await prisma.$transaction(async (tx) => {
    const request = await lock(tx, mine.request, requestId);
    const contractor = request?.job?.contractor;
    if (!request || !contractor || request.status !== "IN_PROGRESS") return "not_found";
    if (!contractor.email) return "no_email";
    const { token, tokenHash } = generateLoginToken("job");
    const visit = visitOf(request.job);
    await tx.job.update({ where: { requestId }, data: { linkHash: tokenHash, linkExpiresAt: linkExpiry(visit, now) } });
    await recordWork(tx, "LINK_SENT", { companyId: mine.companyId, requestId, contractorId: contractor.id, actorId: actor.id, actorName: actor.name, detail: contractor.name });
    return { to: contractor.email, visit, token, title: request.title, company: request.unit.property.company.name };
  });
  if (typeof saved === "string") return saved;
  const { to, token, ...rest } = saved;
  return (await trySend({ to, ...buildJobEmail({ ...rest, url: jobUrl(token), updated: true }) })) ? "sent" : "failed";
}

const money = (amount: number) => amount.toLocaleString("en-US", { style: "currency", currency: "USD" });

// Completes a request, or changes the cost of one that is completed. A null
// cost leaves it as it is.
export async function completeJob(mine: ManagerFilters, actor: Actor, requestId: string, cost: number | null): Promise<"ok" | "not_found"> {
  return prisma.$transaction(async (tx) => {
    const request = await lock(tx, mine.request, requestId);
    if (!request) return "not_found";
    const event = { companyId: mine.companyId, requestId, contractorId: request.job?.contractorId, actorId: actor.id, actorName: actor.name };
    if (request.status !== "RESOLVED") {
      await tx.maintenanceRequest.update({ where: { id: requestId }, data: { status: "RESOLVED" } });
      await recordWork(tx, "COMPLETED", event);
    }
    const before = request.job?.cost;
    if (cost !== null && (before == null || Number(before) !== cost)) {
      await tx.job.upsert({ where: { requestId }, create: { requestId, cost }, update: { cost } });
      await recordWork(tx, "COST_SET", { ...event, detail: before == null ? money(cost) : `${money(Number(before))} to ${money(cost)}` });
    }
    return "ok";
  });
}

// Starts over: the contractor's link ends, and someone has to be assigned
// again. The cost, notes and photos stay.
export async function reopenJob(mine: ManagerFilters, actor: Actor, requestId: string): Promise<"ok" | "not_found"> {
  return prisma.$transaction(async (tx) => {
    const request = await lock(tx, mine.request, requestId);
    if (request?.status !== "RESOLVED") return "not_found";
    await tx.maintenanceRequest.update({ where: { id: requestId }, data: { status: "OPEN" } });
    await tx.job.updateMany({
      where: { requestId },
      data: { contractorId: null, visitDate: null, visitStart: null, visitEnd: null, confirmedAt: null, doneAt: null, linkHash: null, linkExpiresAt: null },
    });
    await recordWork(tx, "REOPENED", { companyId: mine.companyId, requestId, contractorId: request.job?.contractorId, actorId: actor.id, actorName: actor.name });
    return "ok";
  });
}

// Hidden, not deleted: the owner can still see it. Before the migration has run
// this fails and the photo stays.
export async function removeJobPhoto(mine: ManagerFilters, actor: Actor, photoId: string): Promise<{ requestId: string } | null> {
  return prisma.$transaction(async (tx) => {
    const found = await tx.jobPhoto.findFirst({ where: { id: photoId, request: mine.request } });
    if (!found || (await tx.jobPhoto.deleteMany({ where: { id: photoId } })).count === 0) return null;
    const { requestId, contractorId } = found;
    await tx.removedJobPhoto.create({ data: { ...found, removedByName: actor.name } });
    await recordWork(tx, "PHOTO_REMOVED", { companyId: mine.companyId, requestId, contractorId, actorId: actor.id, actorName: actor.name });
    return { requestId };
  });
}

// Empty for everyone but the company's owner
export async function getRemovedPhotos(mine: ManagerFilters, where: { id: string } | { requestId: string }) {
  try {
    return await prisma.removedJobPhoto.findMany({
      where: { ...where, request: { AND: [mine.request, { unit: { property: { company: { ownerId: mine.userId } } } }] } },
      orderBy: { removedAt: "asc" },
    });
  } catch (error) {
    if (tablesMissing(error)) return [];
    throw error;
  }
}

/* ---------- For the contractor's link ---------- */

export type OpenJob = JobRequest & { job: NonNullable<JobRequest["job"]> & { contractor: NonNullable<NonNullable<JobRequest["job"]>["contractor"]> } };

// What a link is good for right now. "finished" still knows the link, but shows
// nothing about the job. Null for links that are old, replaced or made up.
async function readLink(db: Tx, token: unknown, now: Date): Promise<OpenJob | "finished" | null> {
  if (!isWellFormedLoginToken(token)) return null;
  const request = await db.maintenanceRequest.findFirst({
    where: { job: { linkHash: hashLoginToken(token, "job"), linkExpiresAt: { gt: now } } },
    include: jobInclude,
  });
  const { company } = request?.unit.property ?? {};
  const contractor = request?.job?.contractor;
  // The database refuses another company's contractor as well
  if (!request || !contractor || contractor.removedAt || contractor.companyId !== company?.id) return null;
  if (company.disabled) return null;
  return request.status === "RESOLVED" ? "finished" : (request as OpenJob);
}

export async function openJob(token: unknown, now = new Date()) {
  try {
    return await readLink(prisma, token, now);
  } catch (error) {
    if (tablesMissing(error)) return null;
    throw error;
  }
}

// Does something with the job if the link still works at that moment
async function withLink<T>(token: unknown, work: (tx: Tx, request: OpenJob) => Promise<T>, now = new Date()): Promise<T | null> {
  const found = await openJob(token, now);
  if (!found || found === "finished") return null;
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "MaintenanceRequest" WHERE "id" = ${found.id} FOR UPDATE`;
    const request = await readLink(tx, token, now);
    return !request || request === "finished" ? null : work(tx, request);
  });
}

const byContractor = (r: OpenJob) => ({ companyId: r.unit.property.company.id, requestId: r.id, contractorId: r.job.contractor.id, actorName: contractorActor(r.job.contractor.name) });

export type LinkAnswer = { ok: boolean; notify?: () => Promise<void> };

// `notify` emails the managers. It is separate, so the contractor needn't wait.
export async function confirmVisit(token: unknown, now = new Date()): Promise<LinkAnswer> {
  const result = await withLink(token, async (tx, request) => {
    const visit = visitOf(request.job);
    if (!visit || request.job.confirmedAt) return { ok: !!visit };
    await tx.job.update({ where: { requestId: request.id }, data: { confirmedAt: now } });
    await recordWork(tx, "CONFIRMED", { ...byContractor(request), detail: formatVisit(visit) });
    return { ok: true, notify: () => tellManagers(request, "confirmed") };
  }, now);
  return result ?? { ok: false };
}

export async function markJobDone(token: unknown, now = new Date()): Promise<LinkAnswer> {
  const result = await withLink(token, async (tx, request) => {
    await tx.job.update({ where: { requestId: request.id }, data: { doneAt: now } });
    await tx.maintenanceRequest.update({ where: { id: request.id }, data: { status: "RESOLVED" } });
    await recordWork(tx, "COMPLETED", byContractor(request));
    return { ok: true, notify: () => tellManagers(request, "done") };
  }, now);
  return result ?? { ok: false };
}

export async function addJobNote(token: unknown, text: string): Promise<boolean> {
  return !!(await withLink(token, (tx, request) => recordWork(tx, "NOTE_ADDED", { ...byContractor(request), detail: text })));
}

const photoCount = (tx: Tx, requestId: string) => tx.jobPhoto.count({ where: { requestId } });

// `save` stores the file. It runs outside the lock, so the limit is checked
// again when it is done.
export async function addJobPhoto(token: unknown, save: () => Promise<string>): Promise<"ok" | "invalid" | "full"> {
  const before = await withLink(token, (tx, request) => photoCount(tx, request.id));
  if (before === null) return "invalid";
  if (before >= MAX_JOB_PHOTOS) return "full";
  const url = await save();
  let result: "ok" | "full" | null = null;
  try {
    result = await withLink(token, async (tx, request) => {
      if ((await photoCount(tx, request.id)) >= MAX_JOB_PHOTOS) return "full";
      await tx.jobPhoto.create({ data: { requestId: request.id, contractorId: request.job.contractor.id, url } });
      await recordWork(tx, "PHOTO_ADDED", byContractor(request));
      return "ok";
    });
  } finally {
    if (result !== "ok") await deletePhoto(url).catch((error) => console.error("An unused photo could not be deleted", error));
  }
  return result ?? "invalid";
}

// What this contractor added, for their own page
export async function getOwnWork(request: OpenJob) {
  const mine = { requestId: request.id, contractorId: request.job.contractor.id };
  const [notes, photos, total] = await Promise.all([
    prisma.workEvent.findMany({ where: { ...mine, action: "NOTE_ADDED" }, orderBy: { createdAt: "asc" }, select: { id: true, detail: true } }),
    prisma.jobPhoto.findMany({ where: mine, orderBy: { createdAt: "asc" }, select: { id: true } }),
    prisma.jobPhoto.count({ where: { requestId: request.id } }),
  ]);
  return { notes, photos, photosLeft: Math.max(0, MAX_JOB_PHOTOS - total) };
}

// The managers who worked on this request and still have the property. If none
// are left, the company's owner.
export async function managersOn(requestId: string): Promise<string[]> {
  const request = await prisma.maintenanceRequest.findUniqueOrThrow({
    where: { id: requestId },
    select: { workEvents: { where: { actorId: { not: null } }, select: { actorId: true } }, unit: { select: { propertyId: true, property: { select: { company: { select: { id: true, ownerId: true } } } } } } },
  });
  const { propertyId, property: { company } } = request.unit;
  const active = { role: "MANAGER", companyId: company.id, NOT: { accountState: { disabledAt: { not: null } } } } satisfies Prisma.UserWhereInput;
  const managers = await prisma.user.findMany({
    where: { ...active, id: { in: request.workEvents.map((e) => e.actorId!) }, OR: [{ managerLimit: null }, { propertyAccess: { some: { propertyId } } }] },
    select: { email: true },
  });
  if (managers.length > 0 || !company.ownerId) return managers.map((m) => m.email!);
  return (await prisma.user.findMany({ where: { ...active, id: company.ownerId }, select: { email: true } })).map((m) => m.email!);
}

async function tellManagers(request: OpenJob, news: "confirmed" | "done"): Promise<void> {
  try {
    const message = buildContractorNews({ news, contractor: request.job.contractor.name, title: request.title, home: homeOf(request), visit: visitOf(request.job), requestId: request.id });
    await Promise.all((await managersOn(request.id)).map((to) => trySend({ to, ...message })));
  } catch (error) {
    console.error("The managers could not be told about a job", request.id, error);
  }
}
