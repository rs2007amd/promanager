import { contactOf } from "./company-contact";
import { build } from "./invite-email";
import { DAYS_AFTER_VISIT, DAYS_WITHOUT_VISIT, formatVisit, type Visit } from "./visits";

const siteUrl = (path: string) => `${(process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || "http://localhost:3000").replace(/\/+$/, "")}${path}`;
export const jobUrl = (token: string) => siteUrl(`/job?token=${token}`);

type Common = { company: string; title: string };
export type VisitNews = "scheduled" | "changed" | "cancelled";

// To the tenant. `who` is empty when the company's own team comes.
export function buildVisitEmail(input: Common & { news: VisitNews; visit: Visit; who?: string; home: string; contactEmail?: string | null }) {
  const { news, visit, who, company, title, home, contactEmail } = input;
  const when = formatVisit(visit);
  const lines = {
    scheduled: ["A repair visit to your home is scheduled.", `When: ${when}`],
    changed: ["Your repair visit has changed. This is the new plan.", `When: ${when}`],
    cancelled: [`The repair visit on ${when} is cancelled.`],
  }[news];
  return build(
    news === "cancelled" ? `Repair visit cancelled: ${title}` : `Repair visit ${news}: ${formatVisit(visit)}`,
    [...lines, ...(news === "cancelled" ? [] : [`Who: ${who ?? company}`]), `Request: ${title}`, `Home: ${home}`],
    { label: "See your request", url: siteUrl("/tenant/maintenance") },
    `Questions? Contact ${contactOf(company, contactEmail)}.`
  );
}

// To the contractor. The rest is on the page, which stops working in time.
export function buildJobEmail(input: Common & { visit: Visit | null; url: string; updated: boolean }) {
  const { visit, company, title, url, updated } = input;
  return build(
    `${updated ? "Updated job" : "Job"} from ${company}: ${title}`,
    [
      updated ? `${company} sent you a new link for this job. Earlier links no longer work.` : `${company} has a repair job for you.`,
      `Job: ${title}`,
      visit ? `Visit: ${formatVisit(visit)}` : `No visit time is set yet. ${company} will be in touch.`,
      `On the job page you can see the details${visit ? ", confirm the visit" : ""}, add notes and photos, and mark the job as done. You don't need an account.`,
    ],
    { label: "See the job", url },
    `The link is only for you. It works until the job is done, and at most ${visit ? `${DAYS_AFTER_VISIT} days after the visit` : `${DAYS_WITHOUT_VISIT} days`}. If you don't know ${company}, you can ignore this email.`
  );
}

// To a contractor whose visit is off. Only the address and the time: they may
// no longer have anything to do with the job, so nothing about it or the tenant.
export function buildVisitOffEmail(input: { company: string; address: string; visit: Visit; stillAssigned: boolean }) {
  const { company, address, visit, stillAssigned } = input;
  return build(
    `Visit cancelled: ${formatVisit(visit)}`,
    [`${company} cancelled this visit. Please don't go.`, `When: ${formatVisit(visit)}`, `Address: ${address}`, ...(stillAssigned ? [`The job is still yours. ${company} will be in touch about a new time.`] : [])],
    undefined,
    `Questions? Contact ${company}.`
  );
}

// To the managers
export function buildContractorNews(input: { news: "confirmed" | "done"; contractor: string; title: string; home: string; visit: Visit | null; requestId: string }) {
  const { news, contractor, title, home, visit, requestId } = input;
  const confirmed = news === "confirmed";
  return build(
    confirmed ? `${contractor} confirmed the visit: ${title}` : `${contractor} finished the job: ${title}`,
    [
      confirmed ? `${contractor} confirmed the visit.` : `${contractor} marked this job as done. The request is now completed.`,
      ...(visit ? [`Visit: ${formatVisit(visit)}`] : []),
      `Request: ${title}`,
      `Home: ${home}`,
      ...(confirmed ? [] : ["You can now record what the job cost, or reopen the request if something isn't right."]),
    ],
    { label: "See the request", url: siteUrl(`/manager/maintenance/${requestId}`) }
  );
}
