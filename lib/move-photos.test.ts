import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { moveOldPhotos } from "@/app/admin/photos/actions";
import { countOldPhotos } from "./move-photos";
import { prisma } from "./prisma";

const PUBLIC = "https://s.public.blob.vercel-storage.com/";
const PRIVATE = "https://s.private.blob.vercel-storage.com/";
const store = vi.hoisted(() => ({ role: "ADMIN", old: new Map<string, string>(), copies: new Map<string, string>(), damaged: "" }));

vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "x", role: store.role } }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// Two stores in memory
vi.mock("@vercel/blob", () => {
  const nameOf = (url: string) => new URL(url).pathname.slice(1);
  return {
    get: async (url: string, { access }: { access: string }) => {
      const body = (access === "public" ? store.old : store.copies).get(nameOf(url));
      return body === undefined ? null : { statusCode: 200, stream: new Blob([body]).stream(), blob: { contentType: "image/png" } };
    },
    put: async (name: string, body: Buffer, { access }: { access: string }) => {
      if (access !== "private") throw new Error("Not private");
      store.copies.set(name, name === store.damaged ? "damaged" : body.toString());
      return { url: PRIVATE + name };
    },
    del: async (url: string) => void store.old.delete(nameOf(url)),
    list: async () => ({ blobs: [...store.old.keys()].map((pathname) => ({ pathname, url: PUBLIC + pathname })), hasMore: false }),
  };
});

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("moving old photos (database)", () => {
  const tag = randomUUID();
  const file = (name: string) => `maintenance/${name}-${tag}.png`;
  const urlOf = async (name: string) =>
    (await prisma.maintenanceRequest.findFirstOrThrow({ where: { title: `${name} ${tag}` } })).photoUrl;

  beforeAll(async () => {
    vi.stubEnv("PRIVATE_BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_s_secret");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const company = await prisma.company.create({ data: { name: tag } });
    const user = await prisma.user.create({
      data: { name: "Ten", email: `${tag}@x.test`, passwordHash: "x", companyId: company.id, tenant: { create: {} } },
      include: { tenant: true },
    });
    const place = { name: tag, address: "x", city: "x", state: "x", zip: "x", propertyType: "x", companyId: company.id };
    const property = await prisma.property.create({
      data: { ...place, units: { create: { unitNumber: "1", bedrooms: 1, bathrooms: 1, monthlyRent: 1 } } },
      include: { units: true },
    });
    for (const name of ["good", "damaged", "missing"]) {
      if (name !== "missing") store.old.set(file(name), `photo ${name}`);
      await prisma.maintenanceRequest.create({
        data: { title: `${name} ${tag}`, description: "x", unitId: property.units[0].id, tenantId: user.tenant!.id, photoUrl: PUBLIC + file(name) },
      });
    }
    store.old.set(file("unused"), "nobody's");
    store.damaged = file("damaged");
  });

  afterAll(async () => {
    await prisma.maintenanceRequest.deleteMany({ where: { title: { endsWith: tag } } });
    await prisma.property.deleteMany({ where: { name: tag } });
    await prisma.user.deleteMany({ where: { email: `${tag}@x.test` } });
    await prisma.company.deleteMany({ where: { name: tag } });
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await prisma.$disconnect();
  });

  it("is for admins only", async () => {
    store.role = "MANAGER";
    await expect(moveOldPhotos({})).rejects.toThrow("Forbidden");
    expect(store.old.size).toBe(3);
    store.role = "ADMIN";
  });

  it("deletes an old photo only when its private copy is identical, and finishes the rest later", async () => {
    expect(await countOldPhotos()).toEqual({ toMove: 2, unused: 1 });
    expect(await moveOldPhotos({})).toEqual({ error: expect.stringContaining("1 moved. 2 had a problem") });
    expect(await urlOf("good")).toBe(PRIVATE + file("good"));
    expect(await urlOf("damaged")).toBe(PUBLIC + file("damaged"));
    expect(await urlOf("missing")).toBe(PUBLIC + file("missing"));
    expect([...store.old.keys()]).toEqual([file("damaged"), file("unused")]);

    store.damaged = "";
    await moveOldPhotos({});
    expect(await urlOf("damaged")).toBe(PRIVATE + file("damaged"));
    expect(store.copies.get(file("damaged"))).toBe("photo damaged");
    expect([...store.old.keys()]).toEqual([file("unused")]);
    expect(await countOldPhotos()).toEqual({ toMove: 0, unused: 1 });
  });
});
