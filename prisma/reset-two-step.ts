// Turns off two-step login for a manager who lost both their phone and their
// recovery codes. They set it up again at the next sign-in.
//   npm run two-step:reset -- manager@example.com
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error("Usage: npm run two-step:reset -- manager@example.com");
  const { count } = await prisma.twoStep.deleteMany({ where: { user: { email } } });
  if (count === 0) throw new Error(`No two-step login found for ${email}. Is DATABASE_URL the right database?`);
  console.log(`Two-step login removed for ${email}.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
