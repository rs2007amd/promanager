import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getJobPhoto } from "@/app/api/job-photos/[id]/route";
import { addNote, addPhoto, confirm, markDone } from "@/app/job/actions";
import JobPage from "@/app/job/page";
import { createContractor, deleteContractor, updateContractor } from "@/app/manager/contractors/actions";
import ContractorPage from "@/app/manager/contractors/[id]/page";
import ContractorsPage from "@/app/manager/contractors/page";
import { assignRequest, completeRequest, deleteJobPhoto, reopenRequest, sendLinkAgain } from "@/app/manager/maintenance/actions";
import RequestPage from "@/app/manager/maintenance/[id]/page";
import ManagerMaintenance from "@/app/manager/maintenance/page";
import TenantMaintenance from "@/app/tenant/maintenance/page";
import { managersOn } from "./jobs";
import { hashLoginToken } from "./login-link";
import { MAX_PHOTO_BYTES } from "./photos";
import { PHONE_ERROR } from "./phone";
import { prisma } from "./prisma";
import { toDateInput } from "./visits";

const { signedIn, blob, sendEmail, later } = vi.hoisted(() => ({
  signedIn: { id: "", role: "MANAGER", name: "Pat" },
  blob: { get: vi.fn(), put: vi.fn(), del: vi.fn() },
  sendEmail: vi.fn(),
  later: [] as (() => Promise<void>)[],
}));
vi.mock("@/auth", () => ({ auth: async () => (signedIn.id ? { user: { ...signedIn } } : null) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => void later.push(work) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  notFound: () => {
    throw new Error("404");
  },
}));
vi.mock("@vercel/blob", () => blob);
vi.mock("./email", () => ({ sendEmail }));

const form = (values: Record<string, string | File>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("contractors and visits (database)", () => {
  const tag = randomUUID().slice(0, 8);
  const inDays = (days: number) => toDateInput(new Date(Date.now() + days * 86_400_000));
  const visit = (days = 3, start = "09:00", end = "11:00") => ({ date: inDays(days), start, end });
  const as = (id: string, role = "MANAGER", name = "Pat") => Object.assign(signedIn, { id, role, name });
  const details = { name: "Changed", trade: "PLUMBER", phone: "334-555-0100", email: "", notes: "", licenseNumber: "", insuranceExpiresAt: "" };

  async function build(letter: string) {
    const company = await prisma.company.create({ data: { name: `Co${letter} ${tag}` } });
    const user = (who: string, role: "MANAGER" | "TENANT", more = {}) =>
      prisma.user.create({ data: { name: `${who}${letter} Lastname${letter}`, email: `${who}${letter}@${tag}.test`.toLowerCase(), passwordHash: "x", role, companyId: company.id, ...more }, include: { tenant: true } });
    const owner = await user("Owner", "MANAGER");
    const manager = await user("Manager", "MANAGER");
    // Has none of the properties
    const limited = await user("Limited", "MANAGER", { managerLimit: { create: {} } });
    await prisma.company.update({ where: { id: company.id }, data: { ownerId: owner.id } });
    const property = await prisma.property.create({
      data: { name: `Place${letter}`, address: `${letter} Main St`, city: "Town", state: "AL", zip: "36104", propertyType: "House", companyId: company.id, units: { create: { unitNumber: "7", bedrooms: 1, bathrooms: 1, monthlyRent: 987 } } },
      include: { units: true },
    });
    const tenant = await user("Ten", "TENANT", { tenant: { create: { phone: `555-${letter}` } } });
    const contractor = await prisma.contractor.create({ data: { companyId: company.id, name: `Fixer${letter} ${tag}`, trade: "PLUMBER", phone: "555-0100", email: `fixer${letter}@${tag}.test`.toLowerCase(), notes: `Secret${letter}` } });
    return { letter, company, owner, manager, limited, property, unit: property.units[0], tenant, contractor };
  }
  type World = Awaited<ReturnType<typeof build>>;
  let a: World, b: World;

  const addRequest = (w: World) =>
    prisma.maintenanceRequest.create({ data: { unitId: w.unit.id, tenantId: w.tenant.tenant!.id, title: `Leak${w.letter}`, description: `Water${w.letter} everywhere`, photoUrl: `https://${w.letter}.private.blob.vercel-storage.com/maintenance/tenant.png` } });
  const mailTo = (to: string) => sendEmail.mock.calls.map(([m]) => m).filter((m) => m.to === to);
  const tokenIn = (text: string) => text.match(/\/job\?token=([\w-]+)/)?.[1] as string;
  const flush = async () => {
    for (const work of later.splice(0)) await work();
  };
  // A request with a visit, and the token its contractor was sent
  async function schedule(w: World, more: Record<string, string> = visit()) {
    as(w.manager.id);
    const request = await addRequest(w);
    expect(await assignRequest(request.id, {}, form({ who: w.contractor.id, ...more }))).toMatchObject({ ok: true });
    const token = tokenIn(mailTo(w.contractor.email!).at(-1).text);
    sendEmail.mockClear();
    return { request, token };
  }
  const jobPage = async (token: string) => renderToStaticMarkup((await JobPage({ searchParams: Promise.resolve({ token }) })) as ReactNode);
  const requestPage = async (id: string) => renderToStaticMarkup((await RequestPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) })) as ReactNode);
  const photoStatus = async (id: string, token?: string) => (await getJobPhoto(new Request(`http://x/api${token ? `?token=${token}` : ""}`), { params: Promise.resolve({ id }) })).status;
  const stateOf = (id: string) => prisma.maintenanceRequest.findUniqueOrThrow({ where: { id }, include: { job: true, jobPhotos: true, workEvents: { orderBy: { createdAt: "asc" } } } });
  let picture: File;
  const refused = { error: expect.stringContaining("no longer works") };

  // Everything the link allows
  async function expectDead(token: string, id: string) {
    const before = await stateOf(id);
    expect(await confirm(token, {})).toMatchObject(refused);
    expect(await addNote(token, {}, form({ note: "Hello" }))).toMatchObject(refused);
    expect(await addPhoto(token, form({ photo: picture }))).toMatchObject(refused);
    expect(await markDone(token, {})).toMatchObject(refused);
    expect(await photoStatus("request", token)).toBe(404);
    const html = await jobPage(token);
    expect(html).not.toMatch(/Water|Main St|555-|Leak/);
    expect(await stateOf(id)).toEqual(before);
    expect(later).toHaveLength(0);
    return html;
  }

  beforeAll(async () => {
    vi.stubEnv("PRIVATE_BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_store_secret");
    picture = new File([new Uint8Array(await sharp({ create: { width: 40, height: 30, channels: 3, background: "red" } }).png().toBuffer())], "a.png", { type: "image/png" });
    a = await build("A");
    b = await build("B");
  });
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendEmail.mockReset().mockResolvedValue({ sent: true });
    blob.get.mockReset().mockImplementation(async () => ({ statusCode: 200, stream: new Blob(["img"]).stream(), blob: { contentType: "image/jpeg" } }));
    blob.put.mockReset().mockImplementation(async () => ({ url: `https://x.private.blob.vercel-storage.com/maintenance/${randomUUID()}.jpeg` }));
    blob.del.mockReset().mockResolvedValue(undefined);
    later.length = 0;
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma.rateLimit.deleteMany({ where: { key: { startsWith: "job-" } } });
    const property = { company: { name: { endsWith: tag } } };
    await prisma.maintenanceRequest.deleteMany({ where: { unit: { property } } });
    await prisma.property.deleteMany({ where: property });
    await prisma.user.deleteMany({ where: { email: { endsWith: `${tag}.test` } } });
    await prisma.company.deleteMany({ where: { name: { endsWith: tag } } });
    await prisma.$disconnect();
  });

  describe("company walls", () => {
    it("refuse every action on another company's contractors and jobs, and change nothing", async () => {
      const theirs = await schedule(b);
      await addPhoto(theirs.token, form({ photo: picture }));
      const photoId = (await stateOf(theirs.request.id)).jobPhotos[0].id;
      const mine = await addRequest(a);
      const snapshot = async () => [await stateOf(theirs.request.id), await stateOf(mine.id), await prisma.contractor.findUnique({ where: { id: b.contractor.id }, include: { events: true } })];
      const before = await snapshot();
      const notFound = { error: expect.stringContaining("not found") };

      for (const [manager, requests] of [[a.manager, [theirs.request.id]], [a.limited, [theirs.request.id, mine.id]]] as const) {
        as(manager.id);
        for (const id of requests) {
          for (const who of ["none", "team", a.contractor.id, b.contractor.id]) expect(await assignRequest(id, {}, form({ who }))).toMatchObject(notFound);
          expect(await sendLinkAgain(id, {})).toMatchObject(notFound);
          expect(await completeRequest(id, {}, form({ cost: "5" }))).toMatchObject(notFound);
          expect(await reopenRequest(id, {})).toMatchObject(notFound);
          await expect(requestPage(id)).rejects.toThrow("404");
        }
        // Their contractor on my own request
        if (manager === a.manager) expect(await assignRequest(mine.id, {}, form({ who: b.contractor.id }))).toMatchObject(notFound);
        expect(await updateContractor(b.contractor.id, {}, form(details))).toMatchObject(notFound);
        expect(await deleteContractor(b.contractor.id, {})).toMatchObject(notFound);
        expect(await deleteJobPhoto(photoId, {})).toMatchObject(notFound);
        expect(await photoStatus(photoId)).toBe(404);
        await expect(ContractorPage({ params: Promise.resolve({ id: b.contractor.id }) })).rejects.toThrow("404");
      }
      expect(await snapshot()).toEqual(before);
      expect(sendEmail).not.toHaveBeenCalled();
      // The database refuses it too
      await expect(prisma.job.create({ data: { requestId: mine.id, contractorId: b.contractor.id } })).rejects.toThrow("different companies");
      await expect(prisma.contractor.update({ where: { id: b.contractor.id }, data: { companyId: a.company.id } })).rejects.toThrow();
    });

    it("list only the company's own, also when searching by name or trade", async () => {
      as(a.manager.id);
      const list = async (q?: string) => renderToStaticMarkup(await ContractorsPage({ searchParams: Promise.resolve({ q }) }));
      for (const q of [undefined, "fixer", "PLUMB"]) {
        const html = await list(q);
        expect(html).toContain(a.contractor.name);
        expect(html).not.toContain(b.contractor.name);
      }
      expect(await list("electric")).toContain("No contractors match");
      const html = await requestPage((await addRequest(a)).id);
      expect(html).toContain(a.contractor.name);
      expect(html).not.toContain(b.contractor.name);
    });

    it("keep tenants and admins out", async () => {
      const request = await addRequest(a);
      for (const role of ["TENANT", "ADMIN", "TWO_STEP_PENDING"]) {
        as(a.manager.id, role);
        await expect(assignRequest(request.id, {}, form({ who: "team" }))).rejects.toThrow("Forbidden");
        await expect(createContractor(null, {}, form(details))).rejects.toThrow("Forbidden");
      }
    });
  });

  describe("the contractor's link", () => {
    it("shows only what the job needs, and opening it changes nothing", async () => {
      const { request, token } = await schedule(a);
      const before = await stateOf(request.id);
      signedIn.id = "";
      const html = await jobPage(token);
      for (const shown of ["LeakA", "WaterA everywhere", "A Main St", "Unit 7", "TenA", "555-A", `CoA ${tag}`, "9:00 AM to 11:00 AM"]) expect(html).toContain(shown);
      for (const hidden of ["LastnameA", a.tenant.email, "987", "SecretA", "ManagerA", a.manager.email]) expect(html).not.toContain(hidden);
      expect(await stateOf(request.id)).toEqual(before);
      // Only the hash is stored
      expect(before.job!.linkHash).toBe(hashLoginToken(token, "job"));
      expect(await photoStatus("request", token)).toBe(200);
    });

    it("takes a confirmation, notes and photos, and then the job is done, once", async () => {
      const { request, token } = await schedule(a);
      signedIn.id = "";
      for (let i = 0; i < 2; i++) expect(await confirm(token, {})).toEqual({ ok: true });
      expect(later).toHaveLength(1);
      await flush();
      expect(sendEmail).toHaveBeenCalledTimes(1);
      expect(mailTo(a.manager.email!)[0]).toMatchObject({ subject: expect.stringContaining("confirmed the visit"), text: expect.stringContaining(`/manager/maintenance/${request.id}`) });

      expect(await addNote(token, {}, form({ note: " " }))).toHaveProperty("error");
      expect(await addNote(token, {}, form({ note: "New washer <b>" }))).toEqual({ ok: true });
      expect(await addPhoto(token, form({ photo: picture }))).toEqual({ ok: true });
      expect(await jobPage(token)).toContain("New washer &lt;b&gt;");
      sendEmail.mockClear();

      const results = await Promise.all([markDone(token, {}), markDone(token, {})]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      await flush();
      expect(sendEmail).toHaveBeenCalledTimes(1);
      expect(mailTo(a.manager.email!)[0].subject).toContain("finished the job");

      const after = await stateOf(request.id);
      expect(after.status).toBe("RESOLVED");
      expect(after.workEvents.map((e) => e.action)).toEqual(["ASSIGNED", "SCHEDULED", "CONFIRMED", "NOTE_ADDED", "PHOTO_ADDED", "COMPLETED"]);
      expect(after.workEvents.at(-1)).toMatchObject({ actorId: null, actorName: `${a.contractor.name} (contractor)` });
      // Using it again
      expect(await expectDead(token, request.id)).toContain("This job is finished");

      as(a.manager.id);
      expect(await requestPage(request.id)).toContain("Cost needed");
      expect(await completeRequest(request.id, {}, form({ cost: "1,250.5" }))).toMatchObject({ ok: true });
      const costed = await stateOf(request.id);
      expect(Number(costed.job!.cost)).toBe(1250.5);
      expect(costed.workEvents.at(-1)).toMatchObject({ action: "COST_SET", detail: "$1,250.50", actorId: a.manager.id });
      expect(await requestPage(request.id)).not.toContain("Cost needed");
      expect(await requestPage(request.id)).toContain("recorded the cost: $1,250.50");

      // A change says both amounts, and saving the same one again adds nothing
      for (const cost of ["900", "900.00"]) expect(await completeRequest(request.id, {}, form({ cost }))).toMatchObject({ ok: true });
      expect((await stateOf(request.id)).workEvents.filter((e) => e.action === "COST_SET")).toHaveLength(2);
      expect(await requestPage(request.id)).toContain("changed the cost from $1,250.50 to $900.00");
    });

    it("stops when it expires, is replaced, or was made up", async () => {
      const { request, token } = await schedule(a);
      expect((await stateOf(request.id)).job!.linkExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 17 * 86_400_000);
      await prisma.job.update({ where: { requestId: request.id }, data: { linkExpiresAt: new Date(Date.now() - 1000) } });
      expect(await expectDead(token, request.id)).toContain("Link not valid");

      as(a.manager.id);
      expect(await sendLinkAgain(request.id, {})).toMatchObject({ ok: true });
      const second = tokenIn(mailTo(a.contractor.email!)[0].text);
      expect(await assignRequest(request.id, {}, form({ who: a.contractor.id, ...visit(4) }))).toMatchObject({ ok: true });
      const third = tokenIn(mailTo(a.contractor.email!)[1].text);
      for (const old of [token, second, "", "x", "a".repeat(43), (await stateOf(request.id)).job!.linkHash!]) await expectDead(old, request.id);
      expect(await jobPage(third)).toContain("LeakA");
    });

    it("ends when the job goes to someone else, is reopened, or the company is disabled", async () => {
      const { request, token } = await schedule(a);
      expect(await assignRequest(request.id, {}, form({ who: "team", ...visit() }))).toMatchObject({ message: expect.stringContaining(`We emailed ${a.contractor.name} that the visit is cancelled`) });
      await expectDead(token, request.id);

      const next = await schedule(a);
      expect(await completeRequest(next.request.id, {}, form({}))).toMatchObject({ ok: true });
      expect(await expectDead(next.token, next.request.id)).toContain("finished");
      expect(await reopenRequest(next.request.id, {})).toMatchObject({ ok: true });
      expect(await stateOf(next.request.id)).toMatchObject({ status: "OPEN", job: { contractorId: null, visitDate: null, linkHash: null } });
      expect(await expectDead(next.token, next.request.id)).toContain("Link not valid");

      const last = await schedule(a);
      await prisma.disabledCompany.create({ data: { companyId: a.company.id } });
      await expectDead(last.token, last.request.id);
      await prisma.disabledCompany.delete({ where: { companyId: a.company.id } });
      expect(await jobPage(last.token)).toContain("LeakA");
      // A new email address
      expect(await updateContractor(a.contractor.id, {}, form({ ...details, name: a.contractor.name, email: `new@${tag}.test` }))).toMatchObject({ message: expect.stringContaining("no longer work") });
      await expectDead(last.token, last.request.id);
      await prisma.contractor.update({ where: { id: a.contractor.id }, data: { email: a.contractor.email } });
    });

    it("opens one job only, also not another company's", async () => {
      const [mine, other, theirs] = [await schedule(a), await schedule(a), await schedule(b)];
      for (const { token } of [mine, other, theirs]) expect(await addPhoto(token, form({ photo: picture }))).toEqual({ ok: true });
      const photoOf = async (j: typeof mine) => (await stateOf(j.request.id)).jobPhotos[0].id;
      expect(await photoStatus(await photoOf(mine), mine.token)).toBe(200);
      for (const j of [other, theirs]) expect(await photoStatus(await photoOf(j), mine.token)).toBe(404);
      expect(await jobPage(theirs.token)).not.toMatch(/LeakA|A Main St/);
      const before = [await stateOf(other.request.id), await stateOf(theirs.request.id)];
      await markDone(mine.token, {});
      expect([await stateOf(other.request.id), await stateOf(theirs.request.id)]).toEqual(before);
    });

    it("takes at most 5 photos, small and real ones", async () => {
      const { request, token } = await schedule(a);
      expect(await addPhoto(token, form({ photo: new File([new Uint8Array(MAX_PHOTO_BYTES + 1)], "big.jpg", { type: "image/jpeg" }) }))).toMatchObject({ error: expect.stringContaining("5 MB") });
      expect(await addPhoto(token, form({ photo: new File(["<script>"], "a.png", { type: "image/png" }) }))).toMatchObject({ error: expect.stringContaining("JPG") });
      expect(blob.put).not.toHaveBeenCalled();
      const results = await Promise.all(Array.from({ length: 7 }, () => addPhoto(token, form({ photo: picture }))));
      expect(results.filter((r) => r.ok)).toHaveLength(5);
      const { jobPhotos } = await stateOf(request.id);
      expect(jobPhotos).toHaveLength(5);
      // Private, as a JPEG, and nothing left behind for the ones that lost
      for (const [name, , options] of blob.put.mock.calls) expect([name, options]).toEqual([expect.stringMatching(/^maintenance\/.+\.jpeg$/), expect.objectContaining({ access: "private", contentType: "image/jpeg" })]);
      expect(blob.put.mock.calls.length - blob.del.mock.calls.length).toBe(5);

      as(a.manager.id);
      expect(await photoStatus(jobPhotos[0].id)).toBe(200);
      blob.del.mockClear();
      expect(await deleteJobPhoto(jobPhotos[0].id, {})).toEqual({ ok: true });
      expect(await photoStatus(jobPhotos[0].id)).toBe(404);
      expect(await addPhoto(token, form({ photo: picture }))).toEqual({ ok: true });
    });

    it("hides a removed photo from everyone but the owner, and says who removed it", async () => {
      const { request, token } = await schedule(a);
      expect(await addPhoto(token, form({ photo: picture }))).toEqual({ ok: true });
      const { id, url } = (await stateOf(request.id)).jobPhotos[0];
      blob.del.mockClear();

      as(a.manager.id, "MANAGER", "Sam");
      expect(await requestPage(request.id)).not.toContain("Removed photos");
      expect(await deleteJobPhoto(id, {})).toEqual({ ok: true });
      // Once only
      expect(await deleteJobPhoto(id, {})).toMatchObject({ error: "Photo not found." });
      expect(blob.del).not.toHaveBeenCalled();
      expect(await prisma.removedJobPhoto.findUnique({ where: { id } })).toMatchObject({ url, requestId: request.id, removedByName: "Sam" });
      const events = (await stateOf(request.id)).workEvents.filter((e) => e.action === "PHOTO_REMOVED");
      expect(events).toMatchObject([{ actorId: a.manager.id, actorName: "Sam", createdAt: expect.any(Date) }]);

      const page = await requestPage(request.id);
      expect(page).toContain("removed a photo");
      expect(page).not.toContain(id);
      expect(await photoStatus(id)).toBe(404);
      expect(await photoStatus(id, token)).toBe(404);
      expect(await jobPage(token)).not.toContain(id);
      for (const user of [a.limited, b.owner]) {
        as(user.id);
        expect(await photoStatus(id)).toBe(404);
      }
      as(a.tenant.id, "TENANT");
      expect(await photoStatus(id)).toBe(404);

      as(a.owner.id);
      expect(await photoStatus(id)).toBe(200);
      const owners = await requestPage(request.id);
      expect(owners).toContain(`/api/job-photos/${id}`);
      expect(owners).toContain("Removed by Sam");
    });

    it("doesn't say a finished job is not confirmed yet", async () => {
      const { request, token } = await schedule(a);
      expect(await requestPage(request.id)).toContain("Not confirmed yet");
      expect(await markDone(token, {})).toMatchObject({ ok: true });
      as(a.manager.id);
      const handledBy = (await requestPage(request.id)).split("Handled by</h2>")[1];
      expect(handledBy).not.toContain("Not confirmed yet");
      expect(handledBy.split("Cost</h2>")[0]).toContain("Completed");
    });
  });

  describe("scheduling emails", () => {
    it("tell the tenant and the contractor about what is new, and nobody about nothing", async () => {
      as(a.manager.id);
      const { id } = await addRequest(a);
      const save = async (values: Record<string, string>) => {
        sendEmail.mockClear();
        const result = await assignRequest(id, {}, form(values));
        return { result, tenant: mailTo(a.tenant.email!), contractor: mailTo(a.contractor.email!), total: sendEmail.mock.calls.length };
      };
      const who = a.contractor.id;

      const assigned = await save({ who });
      expect([assigned.tenant.length, assigned.contractor.length]).toEqual([0, 1]);
      expect(assigned.contractor[0].text).toContain("No visit time is set yet");

      const scheduled = await save({ who, ...visit() });
      expect(scheduled.total).toBe(2);
      expect(scheduled.tenant[0]).toMatchObject({ subject: expect.stringContaining("visit scheduled"), text: expect.stringMatching(new RegExp(`9:00 AM to 11:00 AM[^]*${a.contractor.name}`)) });
      expect(scheduled.tenant[0].text).not.toContain("token=");
      expect(scheduled.contractor[0].text).toContain("9:00 AM to 11:00 AM");
      expect(scheduled.contractor[0].text).not.toMatch(/Main St|555-A|LastnameA/);

      expect(await save({ who, ...visit() })).toMatchObject({ total: 0, result: { message: expect.stringContaining("nobody was emailed") } });

      await confirm(tokenIn(scheduled.contractor[0].text), {});
      const moved = await save({ who, ...visit(3, "13:00", "14:00") });
      expect(moved.tenant[0].subject).toContain("visit changed");
      expect(moved.contractor[0].subject).toContain("Updated job");
      expect((await stateOf(id)).job!.confirmedAt).toBeNull();

      const inHouse = await save({ who: "team", ...visit(3, "13:00", "14:00") });
      expect([inHouse.tenant.length, inHouse.contractor.length]).toEqual([1, 1]);
      expect(inHouse.contractor[0].subject).toContain("Visit cancelled");
      expect(inHouse.tenant[0].text).toContain(`Who: CoA ${tag}`);

      const cancelled = await save({ who: "team" });
      expect(cancelled.tenant[0].subject).toContain("cancelled");
      expect((await stateOf(id)).status).toBe("IN_PROGRESS");
      expect(await save({ who: "none" })).toMatchObject({ total: 0 });
      expect((await stateOf(id)).status).toBe("OPEN");

      expect(await save({ who: "none", ...visit() })).toMatchObject({ total: 0, result: { error: expect.stringContaining("Choose who") } });
      expect(await save({ who, ...visit(-9) })).toMatchObject({ total: 0, result: { fieldErrors: { date: expect.anything() } } });
      await completeRequest(id, {}, form({}));
      expect(await save({ who, ...visit() })).toMatchObject({ total: 0, result: { error: expect.stringContaining("Reopen") } });
    });

    it("tell a contractor that their visit is off, with only the address and the time", async () => {
      const { id: otherId, email: otherEmail } = await prisma.contractor.create({ data: { companyId: a.company.id, name: "Second Fixer", trade: "PLUMBER", phone: "555-0177", email: `second@${tag}.test` } });
      const notice = (to = a.contractor.email!) => mailTo(to).filter((m) => m.subject.startsWith("Visit cancelled"));
      const onlyWhatItMay = (m: { subject: string; text: string; html: string }) => {
        expect(m.text).toMatch(/9:00 AM to 11:00 AM[^]*A Main St, Town, AL 36104/);
        for (const part of [m.subject, m.text, m.html]) expect(part).not.toMatch(/TenA|Lastname|555-|LeakA|WaterA|Unit 7|token=|Second Fixer|@/);
      };

      // To another contractor, also when the time changes at once
      const moved = await schedule(a);
      expect((await assignRequest(moved.request.id, {}, form({ who: otherId, ...visit(5, "15:00", "16:00") }))).message).toContain(`We emailed ${a.contractor.name} that the visit is cancelled`);
      expect(sendEmail).toHaveBeenCalledTimes(3);
      expect(notice()).toHaveLength(1);
      onlyWhatItMay(notice()[0]);
      expect(notice()[0].text).not.toMatch(/3:00 PM|still yours/);
      expect(mailTo(otherEmail!)[0].subject).toContain("Job from");
      await expectDead(moved.token, moved.request.id);

      // To nobody
      const dropped = await schedule(a);
      await assignRequest(dropped.request.id, {}, form({ who: "none" }));
      expect(notice()).toHaveLength(1);
      onlyWhatItMay(notice()[0]);
      await expectDead(dropped.token, dropped.request.id);

      // Only the visit is cancelled: one email, and the link they have goes on working
      const kept = await schedule(a);
      await assignRequest(kept.request.id, {}, form({ who: a.contractor.id }));
      expect(mailTo(a.contractor.email!)).toHaveLength(1);
      onlyWhatItMay(notice()[0]);
      expect(notice()[0].text).toContain("still yours");
      expect(await jobPage(kept.token)).toContain("No time is set yet");
      // An expired link doesn't come back to life
      await assignRequest(kept.request.id, {}, form({ who: a.contractor.id, ...visit() }));
      const latest = tokenIn(mailTo(a.contractor.email!).at(-1).text);
      await prisma.job.update({ where: { requestId: kept.request.id }, data: { linkExpiresAt: new Date(Date.now() - 1000) } });
      await assignRequest(kept.request.id, {}, form({ who: a.contractor.id }));
      await expectDead(latest, kept.request.id);

      // Nothing to cancel, or it is long over
      sendEmail.mockClear();
      expect((await assignRequest(kept.request.id, {}, form({ who: "team" }))).message).toContain("please let them know");
      const past = await schedule(a);
      await prisma.job.update({ where: { requestId: past.request.id }, data: { visitDate: new Date(Date.now() - 5 * 86_400_000) } });
      expect((await assignRequest(past.request.id, {}, form({ who: otherId }))).message).toContain("please let them know");
      expect(notice()).toHaveLength(0);

      const failing = await schedule(a);
      sendEmail.mockRejectedValue(new Error("down"));
      expect((await assignRequest(failing.request.id, {}, form({ who: "none" }))).message).toContain(`couldn't email ${a.contractor.name} that the visit is cancelled`);
      expect((await stateOf(failing.request.id)).status).toBe("OPEN");
    });

    it("say so when they couldn't be sent, and keep what was saved", async () => {
      as(a.manager.id);
      const { id } = await addRequest(a);
      sendEmail.mockRejectedValue(new Error("down"));
      const { message } = await assignRequest(id, {}, form({ who: a.contractor.id, ...visit() }));
      expect(message).toMatch(/couldn't email the tenant[^]*couldn't email Fixer/);
      expect((await stateOf(id)).job!.visitStart).toBe(540);

      const { id: noEmail } = await prisma.contractor.create({ data: { companyId: a.company.id, name: "Phone Only", trade: "OTHER", phone: "555-0199" } });
      sendEmail.mockReset().mockResolvedValue({ sent: true });
      expect((await assignRequest(id, {}, form({ who: noEmail, ...visit() }))).message).toContain("please call them");
      expect((await stateOf(id)).job!.linkHash).toBeNull();
      expect(await sendLinkAgain(id, {})).toMatchObject({ error: expect.stringContaining("no email") });
    });

    it("go to the managers on the request who can still see it, or else to the owner", async () => {
      const { request, token } = await schedule(a);
      expect(await managersOn(request.id)).toEqual([a.manager.email]);
      as(a.owner.id);
      await sendLinkAgain(request.id, {});
      expect((await managersOn(request.id)).sort()).toEqual([a.manager.email, a.owner.email].sort());
      expect(token).toBeTruthy();

      const other = await schedule(a);
      await prisma.managerLimit.create({ data: { userId: a.manager.id } });
      expect(await managersOn(other.request.id)).toEqual([a.owner.email]);
      await prisma.managerLimit.delete({ where: { userId: a.manager.id } });
      await prisma.accountState.upsert({ where: { userId: a.manager.id }, create: { userId: a.manager.id, disabledAt: new Date() }, update: { disabledAt: new Date() } });
      expect(await managersOn(other.request.id)).toEqual([a.owner.email]);
      await prisma.accountState.delete({ where: { userId: a.manager.id } });
    });

    it("can't be used to flood a mailbox", async () => {
      const { request } = await schedule(a);
      let last;
      for (let i = 0; i < 20; i++) last = await sendLinkAgain(request.id, {});
      expect(last).toMatchObject({ error: expect.stringContaining("Too many") });
      expect(sendEmail.mock.calls.length).toBe(19);
    });
  });

  it("shows tenants the visit, but not the cost, notes or photos", async () => {
    const { request, token } = await schedule(a);
    await addNote(token, {}, form({ note: "Tenant was rude" }));
    as(a.tenant.id, "TENANT");
    const html = renderToStaticMarkup((await TenantMaintenance()) as ReactNode);
    expect(html).toContain("Scheduled");
    expect(html).toContain(a.contractor.name);
    expect(html).not.toMatch(/rude|SecretA|555-0100/);
    expect(await photoStatus("request")).toBe(404);
    // One from before this feature
    await prisma.job.delete({ where: { requestId: request.id } });
    as(a.manager.id);
    const page = await requestPage(request.id);
    expect(page).toContain("Assigned");
    expect(page).toContain("Handled in-house");
    expect(renderToStaticMarkup(await ManagerMaintenance())).toContain("In-house");
  });

  it("goes by the day at the property in the evening, when it is already tomorrow in UTC", async () => {
    const { request } = await schedule(a, {});
    await prisma.contractor.update({ where: { id: a.contractor.id }, data: { insuranceExpiresAt: new Date("2027-01-08T00:00:00Z") } });
    const pages = async () => [
      await requestPage(request.id),
      renderToStaticMarkup(await ContractorPage({ params: Promise.resolve({ id: a.contractor.id }) })),
      renderToStaticMarkup(await ContractorsPage({ searchParams: Promise.resolve({}) })),
    ];
    try {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-09T03:00:00Z") }); // 9 PM on Jan 8 in Alabama
      for (const html of await pages()) expect(html).not.toMatch(/expired/i);
      vi.setSystemTime(new Date("2027-01-09T06:00:00Z"));
      for (const html of await pages()) expect(html).toMatch(/expired/i);
    } finally {
      vi.useRealTimers();
      await prisma.contractor.update({ where: { id: a.contractor.id }, data: { insuranceExpiresAt: null } });
    }
    const { createdAt, job } = await stateOf(request.id);
    const html = await requestPage(request.id);
    for (const moment of [createdAt, job!.linkExpiresAt!]) expect(html).toContain(`<time dateTime="${moment.toISOString()}">`);
  });

  it("keeps the directory: adds, changes, warns about insurance, and removes only who is free", async () => {
    as(b.manager.id);
    expect(await createContractor(null, {}, form({ ...details, name: "", email: "bad", insuranceExpiresAt: "soon" }))).toMatchObject({ fieldErrors: { name: expect.anything(), email: expect.anything(), insuranceExpiresAt: expect.anything() } });
    const { request } = await schedule(b);
    await expect(createContractor(request.id, {}, form({ ...details, name: "New One", insuranceExpiresAt: "2020-01-31" }))).rejects.toThrow(`redirect /manager/maintenance/${request.id}?contractor=`);
    // Another company's request isn't returned to
    const foreign = await addRequest(a);
    await expect(createContractor(foreign.id, {}, form({ ...details, name: "New Two" }))).rejects.toThrow(/redirect \/manager\/contractors$/);
    const added = await prisma.contractor.findFirstOrThrow({ where: { companyId: b.company.id, name: "New One" } });
    expect(added.insuranceExpiresAt).toEqual(new Date("2020-01-31T00:00:00Z"));
    const page = async (id: string) => renderToStaticMarkup(await ContractorPage({ params: Promise.resolve({ id }) }));
    expect(await page(added.id)).toContain("Insurance expired");

    await updateContractor(added.id, {}, form({ ...details, name: "New One", phone: "(334) 555-0177", insuranceExpiresAt: inDays(300) }));
    expect(await prisma.workEvent.findFirst({ where: { contractorId: added.id, action: "CONTRACTOR_CHANGED" } })).toMatchObject({ detail: "New One: phone, insurance date" });
    expect(await prisma.contractor.findUnique({ where: { id: added.id } })).toMatchObject({ phone: "+13345550177" });

    // The server refuses what isn't a phone number, whatever the browser let through
    const bad = form({ ...details, name: "New One", phone: "Miller" });
    const refused = { fieldErrors: { phone: [PHONE_ERROR] }, values: { phone: "Miller" } };
    expect(await updateContractor(added.id, {}, bad)).toMatchObject(refused);
    expect(await createContractor(null, {}, bad)).toMatchObject(refused);
    expect(await prisma.contractor.findUnique({ where: { id: added.id } })).toMatchObject({ phone: "+13345550177" });

    // One saved before this was checked is shown and flagged, until it's fixed
    const list = async () => renderToStaticMarkup(await ContractorsPage({ searchParams: Promise.resolve({ q: "New One" }) }));
    await prisma.contractor.update({ where: { id: added.id }, data: { phone: "Miller" } });
    expect(await list()).toMatch(/Miller.*Fix number/);
    expect(await list()).not.toContain("tel:Miller");
    expect(await page(added.id)).toContain("The saved number isn&#x27;t valid.");
    await updateContractor(added.id, {}, form({ ...details, name: "New One", phone: "334.555.0177" }));
    expect(await list()).toContain('href="tel:+13345550177"');
    expect(await list()).toContain("(334) 555-0177");
    expect(await list()).not.toContain("Fix number");
    expect(await page(added.id)).not.toContain("The saved number");

    expect(await deleteContractor(b.contractor.id, {})).toMatchObject({ error: expect.stringContaining("open jobs") });
    for (const r of await prisma.maintenanceRequest.findMany({ where: { job: { contractorId: b.contractor.id }, status: "IN_PROGRESS" } })) await completeRequest(r.id, {}, form({}));
    await expect(deleteContractor(b.contractor.id, {})).rejects.toThrow("redirect");
    expect(renderToStaticMarkup(await ContractorsPage({ searchParams: Promise.resolve({}) }))).not.toContain(b.contractor.name);
    expect(await requestPage(request.id)).toContain(b.contractor.name);
    expect(await assignRequest((await addRequest(b)).id, {}, form({ who: b.contractor.id }))).toMatchObject({ error: expect.stringContaining("not found") });

    // A manager without the property shares the list, but doesn't see the job
    as(b.limited.id);
    expect(await page(b.contractor.id)).not.toContain("LeakB");
  });
});
