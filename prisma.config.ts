import { defineConfig } from "prisma/config";
import "./prisma/env";

// Settings for the Prisma command line. The app itself connects in lib/prisma.ts.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Migrations need a direct connection, not a pooled one. Not read with
    // env(), because `prisma generate` has to work without a database.
    url: process.env.DATABASE_URL ?? "",
  },
});
