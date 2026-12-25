import { createHash } from "node:crypto";
import { prisma } from "./prisma";

export type Limit = {
  name: string;
  max: number;
  windowMinutes: number;
  // Refuse instead of allow when attempts can't be counted
  failClosed?: boolean;
};

// Hashed so the table doesn't hold a readable list of emails and addresses
function keyFor(limit: Limit, subject: string): string {
  return `${limit.name}:${createHash("sha256").update(subject).digest("hex")}`;
}

// Counts one attempt and says whether it is allowed. A single statement, so
// many requests at the same moment can't slip past the limit. The window
// starts at the first attempt and isn't extended by later ones.
//
// If counting itself fails (for example, the table's migration hasn't run
// yet) the attempt is allowed, unless the limit says `failClosed`: a broken
// counter shouldn't lock everyone out.
export async function takeAttempt(limit: Limit, subject: string): Promise<boolean> {
  try {
    const rows = await prisma.$queryRaw<{ count: number }[]>`
      INSERT INTO "RateLimit" ("key", "count", "resetAt")
      VALUES (
        ${keyFor(limit, subject)},
        1,
        (now() AT TIME ZONE 'utc') + ${limit.windowMinutes}::int * interval '1 minute'
      )
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE
          WHEN "RateLimit"."resetAt" <= (now() AT TIME ZONE 'utc') THEN 1
          ELSE LEAST("RateLimit"."count" + 1, 1000000)
        END,
        "resetAt" = CASE
          WHEN "RateLimit"."resetAt" <= (now() AT TIME ZONE 'utc') THEN EXCLUDED."resetAt"
          ELSE "RateLimit"."resetAt"
        END
      RETURNING "count"`;
    return rows[0].count <= limit.max;
  } catch (error) {
    console.error(`Rate limit "${limit.name}" could not be checked`, error);
    return !limit.failClosed;
  }
}

// Gives back one attempt that shouldn't count, such as a successful sign-in
export async function refundAttempt(limit: Limit, subject: string): Promise<void> {
  await quietly(limit, () =>
    prisma.rateLimit.updateMany({
      where: { key: keyFor(limit, subject), count: { gt: 0 } },
      data: { count: { decrement: 1 } },
    })
  );
}

export async function clearAttempts(limit: Limit, subject: string): Promise<void> {
  await quietly(limit, () => prisma.rateLimit.deleteMany({ where: { key: keyFor(limit, subject) } }));
}

export async function deleteExpiredLimits(): Promise<number> {
  const { count } = await prisma.rateLimit.deleteMany({ where: { resetAt: { lt: new Date() } } });
  return count;
}

async function quietly(limit: Limit, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    console.error(`Rate limit "${limit.name}" could not be updated`, error);
  }
}
