import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "./prisma";
import { testCompany } from "./test-company";
import { totpCode, totpStep } from "./totp";
import {
  checkTwoStepCode,
  finishSetup,
  hasTwoStep,
  newRecoveryCodes,
  newSetup,
  normalizeCode,
  openSetup,
  removeTwoStep,
  replaceRecoveryCodes,
  seal,
  unseal,
} from "./two-step";

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "test-secret");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("sealed values", () => {
  it("open only for the same user, purpose and AUTH_SECRET, and if unchanged", () => {
    const sealed = seal(Buffer.from("hello"), "secret:a");
    expect(unseal(sealed, "secret:a")?.toString()).toBe("hello");
    expect(unseal(sealed, "secret:b")).toBeNull();
    expect(unseal(sealed, "setup:a")).toBeNull();
    expect(unseal(`${sealed.slice(0, -2)}${sealed.endsWith("AA") ? "BB" : "AA"}`, "secret:a")).toBeNull();
    expect(unseal("", "secret:a")).toBeNull();
    vi.stubEnv("AUTH_SECRET", "another");
    expect(unseal(sealed, "secret:a")).toBeNull();
  });

  it("setup expires and belongs to one user", () => {
    const { secret, sealed } = newSetup("a", 1_000);
    expect(openSetup("a", sealed, 2_000)?.equals(secret)).toBe(true);
    expect(openSetup("b", sealed, 2_000)).toBeNull();
    expect(openSetup("a", sealed, 1_000 + 16 * 60_000)).toBeNull();
    expect(openSetup("a", undefined)).toBeNull();
  });
});

describe("recovery codes", () => {
  it("are unique and easy to type", () => {
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);
    expect(normalizeCode(" abcd-efgh ijkl-2345 ")).toBe("ABCDEFGHIJKL2345");
    expect(normalizeCode(null)).toBe("");
  });
});

it("refuses every code when attempts can't be counted", async () => {
  vi.spyOn(prisma, "$queryRaw").mockRejectedValue(new Error("offline"));
  expect(await checkTwoStepCode("someone", "123456")).toBe("rate_limited");
});

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("two-step login (database)", () => {
  const domain = `${randomUUID()}.test`;
  const newManager = async () =>
    (
      await prisma.user.create({
        data: { name: "Pat", email: `${randomUUID()}@${domain}`, passwordHash: "x", role: "MANAGER", companyId: await testCompany(domain) },
      })
    ).id;
  // Set up two steps ago, so the previous, current and next codes are unused
  const enrolled = async () => {
    const id = await newManager();
    const { secret, sealed } = newSetup(id);
    const step = totpStep();
    const result = await finishSetup(id, sealed, totpCode(secret, step));
    if (!result.ok) throw new Error(result.reason);
    await prisma.twoStep.update({ where: { userId: id }, data: { lastStep: step - 2 } });
    return { id, secret, step, codes: result.recoveryCodes };
  };

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { endsWith: domain } } });
    await prisma.company.deleteMany({ where: { name: domain } });
    await prisma.rateLimit.deleteMany({ where: { key: { startsWith: "two-step:" } } });
    await prisma.$disconnect();
  });

  it("stores nothing until the code is right, and nothing readable after", async () => {
    const id = await newManager();
    const { secret, sealed } = newSetup(id);
    const wrong = totpCode(secret, totpStep() + 50);
    expect(await finishSetup(id, sealed, wrong)).toEqual({ ok: false, reason: "invalid" });
    expect(await hasTwoStep(id)).toBe(false);

    const result = await finishSetup(id, sealed, totpCode(secret, totpStep()));
    expect(result.ok).toBe(true);
    const row = await prisma.twoStep.findUniqueOrThrow({ where: { userId: id }, include: { recoveryCodes: true } });
    expect(row.recoveryCodes).toHaveLength(10);
    expect(Buffer.from(row.secret!, "base64url").includes(secret)).toBe(false);
  });

  it("never replaces an existing setup", async () => {
    const { id, secret, step } = await enrolled();
    const other = newSetup(id);
    expect(await finishSetup(id, other.sealed, totpCode(other.secret, totpStep()))).toEqual({
      ok: false,
      reason: "exists",
    });
    expect(await checkTwoStepCode(id, totpCode(secret, step))).toBe("ok");
  });

  it("accepts each app code once, even when sent many times at once", async () => {
    const { id, secret, step } = await enrolled();
    const code = totpCode(secret, step);
    const results = await Promise.all(Array.from({ length: 5 }, () => checkTwoStepCode(id, code)));
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
    expect(await checkTwoStepCode(id, totpCode(secret, step - 1))).not.toBe("ok");
  });

  it("accepts each recovery code once, only for its owner", async () => {
    const [a, b] = [await enrolled(), await enrolled()];
    expect(await checkTwoStepCode(b.id, a.codes[0])).toBe("invalid");
    expect(await checkTwoStepCode(a.id, a.codes[0].toLowerCase())).toBe("ok");
    expect(await checkTwoStepCode(a.id, a.codes[0])).toBe("invalid");
    const fresh = await replaceRecoveryCodes(a.id);
    expect(await checkTwoStepCode(a.id, a.codes[1])).toBe("invalid");
    expect(await checkTwoStepCode(a.id, fresh[0])).toBe("ok");
  });

  it("blocks guessing after 5 wrong codes, even for the right one", async () => {
    const { id, codes } = await enrolled();
    for (let i = 0; i < 5; i++) expect(await checkTwoStepCode(id, "wrong")).toBe("invalid");
    expect(await checkTwoStepCode(id, codes[0])).toBe("rate_limited");
  });

  it("removing it also removes the recovery codes", async () => {
    const { id, codes } = await enrolled();
    await removeTwoStep(id);
    expect(await hasTwoStep(id)).toBe(false);
    expect(await checkTwoStepCode(id, codes[0])).toBe("invalid");
  });
});
