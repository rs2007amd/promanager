// Creates an admin account. There is no page for this on purpose.
//   npm run admin:create -- admin@example.com "Full Name"
import "./env";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { generateTempPassword } from "../lib/passwords";
import { prisma } from "../lib/prisma";

const input = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  name: z.string().trim().min(2).max(100),
});

async function main() {
  const parsed = input.safeParse({ email: process.argv[2], name: process.argv[3] });
  if (!parsed.success) throw new Error('Usage: npm run admin:create -- admin@example.com "Full Name"');
  const { email, name } = parsed.data;

  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw new Error(`${email} already has an account. Use a different email for the admin.`);
  }
  const password = generateTempPassword();
  await prisma.user.create({
    data: { email, name, role: "ADMIN", passwordHash: await bcrypt.hash(password, 12) },
  });
  console.log(`Admin created: ${email}\nPassword: ${password}`);
  console.log("Save the password now; it is not shown again. Sign in right away to set up two-step login.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
