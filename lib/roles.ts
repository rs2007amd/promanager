// Roles as stored in the database
export type Role = "ADMIN" | "MANAGER" | "TENANT";

// What a session can have. TWO_STEP_PENDING: someone who hasn't finished
// two-step login. It is a role of its own so that every check for a real role
// refuses it. Never treat "not a manager" as "a tenant".
export type SessionRole = Role | "TWO_STEP_PENDING";

const homes: Record<SessionRole, string> = {
  ADMIN: "/admin",
  MANAGER: "/manager",
  TENANT: "/tenant",
  TWO_STEP_PENDING: "/two-step",
};

export function homeFor(role: SessionRole): string {
  return homes[role];
}

// Admins and managers can see or change other people's data. Tenants can turn
// two-step login on themselves.
export function needsTwoStep(role: unknown): boolean {
  return role === "ADMIN" || role === "MANAGER";
}

export const roleLabels: Record<Role, string> = { ADMIN: "Admin", MANAGER: "Manager", TENANT: "Tenant" };
