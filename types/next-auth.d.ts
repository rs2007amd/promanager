import { DefaultSession } from "next-auth";
import type { Role, SessionRole } from "@/lib/roles";

declare module "next-auth" {
  interface User {
    role: Role;
    // Set only by the second step of an admin's or manager's sign-in
    twoStep?: boolean;
  }
  interface Session {
    user: { id: string; role: SessionRole; signedInAt: number } & Omit<
      NonNullable<DefaultSession["user"]>,
      "id" | "role" | "twoStep" | "signedInAt"
    >;
  }
}
