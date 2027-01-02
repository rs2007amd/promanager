import type { Prisma } from "./generated/prisma/client";
import { prisma } from "./prisma";
import { tablesMissing } from "./property-access";

// What to call a tenant and where to email them. Someone who hasn't accepted
// their invitation has no address on their account, and maybe no name.

// JOINED: has an account to sign in to. NO_LOGIN: was added without inviting them.
export type TenantStatus = "JOINED" | "INVITED" | "INVITE_EXPIRED" | "INVITE_CANCELLED" | "NO_LOGIN";

export type TenantContact = {
  name: string; // the address if there is no name yet
  email: string | null; // null: nowhere to email them
  // For lists and titles, next to the status. Below the name: their address, also
  // that of a cancelled invitation, or "No email". Null if it is the name already.
  subtitle: string | null;
  greyName: boolean; // the name is only the address of a cancelled invitation
  status: TenantStatus;
  hasLogin: boolean; // false until they accept; then they can't open links to their pages
  canBeInvited: boolean; // never signed in, as far as we know
  invitation: { email: string; expiresAt: Date; invitedBy: string } | null; // open or expired
};

export const contactSelect = {
  id: true,
  user: { select: { name: true, email: true, accountState: { select: { disabledAt: true, lastActiveAt: true } } } },
} satisfies Prisma.TenantSelect;

type Row = Prisma.TenantGetPayload<{ select: typeof contactSelect }>;
export type InvitationRow = { email: string; expiresAt: Date; cancelledAt: Date | null; invitedBy: string };

// An invitation counts until they have used their account, and only for the
// address the account has now, if it has one
export const stillCounts = (user: Row["user"], invitation: { email: string }) =>
  !user.accountState?.lastActiveAt && (user.email === null || user.email === invitation.email);

export function toContact({ user }: Pick<Row, "user">, row: InvitationRow | null | undefined, now = new Date()): TenantContact {
  const counts = !!row && stillCounts(user, row);
  const invitation = counts && !row.cancelledAt ? { email: row.email, expiresAt: row.expiresAt, invitedBy: row.invitedBy } : null;
  const hasLogin = user.email !== null;
  const name = user.name || row?.email || "Tenant";
  const address = user.email ?? row?.email ?? null;
  return {
    name,
    email: user.email ?? invitation?.email ?? null,
    subtitle: address === name ? null : (address ?? "No email"),
    greyName: !hasLogin && !invitation && address === name,
    status: invitation ? (invitation.expiresAt > now ? "INVITED" : "INVITE_EXPIRED") : hasLogin ? "JOINED" : row ? "INVITE_CANCELLED" : "NO_LOGIN",
    hasLogin,
    canBeInvited: !user.accountState?.lastActiveAt && !user.accountState?.disabledAt,
    invitation,
  };
}

// By tenant id. The app can go live a few minutes before the migration that
// adds invitations; until then nobody is invited.
export async function getContacts(tenantIds: string[]): Promise<Map<string, TenantContact>> {
  const where = { id: { in: [...new Set(tenantIds)] } };
  const [tenants, invitations] = await Promise.all([
    prisma.tenant.findMany({ where, select: contactSelect }),
    prisma.tenantInvitation.findMany({ where: { tenantId: where.id } }).catch((error) => {
      if (tablesMissing(error)) return [];
      throw error;
    }),
  ]);
  const byTenant = new Map(invitations.map((i) => [i.tenantId, i]));
  return new Map(tenants.map((t) => [t.id, toContact(t, byTenant.get(t.id))]));
}

export async function getContact(tenantId: string): Promise<TenantContact> {
  const contact = (await getContacts([tenantId])).get(tenantId);
  if (!contact) throw new Error("Tenant not found");
  return contact;
}

// For emails to someone who can't sign in yet, in place of a link to their pages
export const noLoginYet = (company: string) =>
  `You don't have an account on PropManager yet. To see your charges online, use the link in the invitation we emailed you, or ask ${company} for a new one.`;
