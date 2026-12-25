import { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface User {
    role: "MANAGER" | "TENANT";
    // Set only by the second step of a manager's sign-in
    twoStep?: boolean;
  }
  interface Session {
    // MANAGER_PENDING: a manager who hasn't finished two-step login. It is a
    // role of its own so that every check for "MANAGER" refuses it.
    user: { id: string; role: "MANAGER" | "TENANT" | "MANAGER_PENDING" } & Omit<
      NonNullable<DefaultSession["user"]>,
      "id" | "role" | "twoStep"
    >;
  }
}
