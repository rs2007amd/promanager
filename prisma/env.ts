import { existsSync } from "node:fs";

// Prisma no longer reads .env by itself. Values that are already set win.
if (existsSync(".env")) process.loadEnvFile(".env");
