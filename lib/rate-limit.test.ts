import { randomUUID } from "node:crypto";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "./prisma";
import { clearAttempts, deleteExpiredLimits, refundAttempt, takeAttempt } from "./rate-limit";

const limit = { name: "test", max: 3, windowMinutes: 15 };
const expireAll = () =>
  prisma.rateLimit.updateMany({
    where: { key: { startsWith: "test:" } },
    data: { resetAt: new Date(Date.now() - 1000) },
  });

// Needs a real database, so it runs in CI, where a throwaway one is set up
describe.skipIf(!process.env.CI)("rate limits (database)", () => {
  afterAll(async () => {
    await prisma.rateLimit.deleteMany({ where: { key: { startsWith: "test:" } } });
    await prisma.$disconnect();
  });

  it("allows up to the limit, separately for each subject", async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await takeAttempt(limit, a));
    expect(results).toEqual([true, true, true, false]);
    expect(await takeAttempt(limit, b)).toBe(true);
  });

  it("holds when many attempts arrive at once", async () => {
    const subject = randomUUID();
    const results = await Promise.all(Array.from({ length: 20 }, () => takeAttempt(limit, subject)));
    expect(results.filter(Boolean)).toHaveLength(3);
  });

  it("starts again after the window, a refund or a clear", async () => {
    const subject = randomUUID();
    for (let i = 0; i < 3; i++) await takeAttempt(limit, subject);
    await refundAttempt(limit, subject);
    expect(await takeAttempt(limit, subject)).toBe(true);
    expect(await takeAttempt(limit, subject)).toBe(false);
    await expireAll();
    expect(await takeAttempt(limit, subject)).toBe(true);
    for (let i = 0; i < 3; i++) await takeAttempt(limit, subject);
    await clearAttempts(limit, subject);
    expect(await takeAttempt(limit, subject)).toBe(true);
  });

  it("sets a window of the right length and stores no readable subject", async () => {
    const subject = `${randomUUID()}@example.com`;
    await takeAttempt(limit, subject);
    const rows = await prisma.rateLimit.findMany({ where: { key: { startsWith: "test:" } } });
    expect(rows.some((r) => r.key.includes(subject))).toBe(false);
    const minutes = Math.max(...rows.map((r) => r.resetAt.getTime() - Date.now())) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThan(16);
  });

  it("deletes only expired counters", async () => {
    const [old, current] = [randomUUID(), randomUUID()];
    await takeAttempt(limit, old);
    await expireAll();
    await takeAttempt(limit, current);
    expect(await deleteExpiredLimits()).toBeGreaterThan(0);
    expect(await prisma.rateLimit.count({ where: { key: { startsWith: "test:" } } })).toBe(1);
  });
});

describe("rate limits when the database fails", () => {
  afterEach(() => vi.restoreAllMocks());

  it("lets people sign in rather than locking everyone out", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(prisma, "$queryRaw").mockRejectedValue(new Error("no table"));
    expect(await takeAttempt(limit, "x")).toBe(true);
  });
});
