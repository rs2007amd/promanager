import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Badge, StatusBadge } from "@/components/status-badge";
import { getRemoved } from "@/lib/accounts";
import { requireAdmin } from "@/lib/authz";
import type { Prisma } from "@/lib/generated/prisma/client";
import { INACTIVE_DAYS, WARNING_DAYS } from "@/lib/inactivity";
import { prisma } from "@/lib/prisma";
import { roleLabels, type Role } from "@/lib/roles";
import { getContacts } from "@/lib/tenant-contact";
import { findInvitedUsers } from "@/lib/tenant-invites";
import { formatLastActive } from "./format";

export const metadata: Metadata = { title: "Accounts" };

const PAGE_SIZE = 50;

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const get = (name: string) => (typeof params[name] === "string" ? params[name].trim().slice(0, 100) : "");
  const q = get("q");
  const role = Object.hasOwn(roleLabels, get("role")) ? (get("role") as Role) : undefined;
  const status = ["active", "disabled"].includes(get("status")) ? get("status") : "";
  const page = Math.min(Math.max(1, Number.parseInt(get("page"), 10) || 1), 10_000);

  const invited = q ? await findInvitedUsers(q) : [];
  const where: Prisma.UserWhereInput = {
    ...(role && { role }),
    ...(q && {
      OR: [
        { name: { contains: q, mode: "insensitive" as const } },
        { email: { contains: q, mode: "insensitive" as const } },
        { id: { in: invited } },
      ],
    }),
    ...(status === "disabled" && { accountState: { disabledAt: { not: null } } }),
    ...(status === "active" && { NOT: { accountState: { disabledAt: { not: null } } } }),
  };
  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: { id: true, name: true, email: true, role: true, accountState: true, company: { select: { name: true } }, tenant: { select: { id: true } } },
    }),
  ]);
  const removed = await getRemoved(users.map((u) => u.id));
  // Tenants who haven't set up an account yet, or never will
  const contacts = await getContacts(users.flatMap((u) => (u.tenant && !u.email ? u.tenant.id : [])));
  const contactOf = (u: (typeof users)[number]) => u.tenant && contacts.get(u.tenant.id);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageLink = (n: number) =>
    `/admin?${new URLSearchParams({ q, role: role ?? "", status, page: String(n) }).toString()}`;

  return (
    <main className="page">
      <PageHeader title="Accounts" description={`${total} ${total === 1 ? "account" : "accounts"}. Managers are disabled after ${INACTIVE_DAYS.MANAGER} days without use, and tenants without a lease after ${INACTIVE_DAYS.TENANT}. They get an email ${WARNING_DAYS} days before.`}
        actions={
          <Link href="/admin/accounts/new" className="btn btn-primary">
            Add manager
          </Link>
        }
      />

      <form className="flex flex-wrap items-end gap-3" role="search">
        <div className="min-w-48 flex-1 space-y-1.5">
          <label htmlFor="q" className="label">
            Name or email
          </label>
          <input id="q" name="q" type="search" defaultValue={q} className="input" />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="role" className="label">
            Role
          </label>
          <select id="role" name="role" defaultValue={role ?? ""} className="input">
            <option value="">All</option>
            {Object.entries(roleLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="status" className="label">
            Status
          </label>
          <select id="status" name="status" defaultValue={status} className="input">
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="disabled">Disabled</option>
          </select>
        </div>
        <button className="btn btn-secondary">Search</button>
      </form>

      {users.length === 0 ? (
        <div className="empty">No accounts match.</div>
      ) : (
        <div className="table-wrap table-cards">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Company</th>
                <th>Status</th>
                <th>Last active</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <Link href={`/admin/accounts/${u.id}`} className="group block min-w-0">
                      <span className={`block font-medium group-hover:text-brand ${contactOf(u)?.greyName ? "text-muted" : ""}`}>{contactOf(u)?.name ?? u.name}</span>
                      <span className="block truncate text-xs text-muted">{u.email ?? contactOf(u)?.subtitle}</span>
                    </Link>
                  </td>
                  <td data-label="Role">
                    <Badge tone={u.role === "TENANT" ? "neutral" : "brand"}>{roleLabels[u.role]}</Badge>
                  </td>
                  <td data-label="Company" className="text-muted">{u.company?.name ?? "—"}</td>
                  <td data-label="Status">
                    <StatusBadge status={removed.has(u.id) ? "REMOVED" : u.accountState?.disabledAt ? "DISABLED" : (contactOf(u)?.status ?? "ACTIVE")} />
                  </td>
                  <td data-label="Last active" className="whitespace-nowrap text-muted">{formatLastActive(u.accountState?.lastActiveAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm text-muted">
          <span>
            Page {page} of {pages}
          </span>
          <span className="flex gap-2">
            {page > 1 && (
              <Link href={pageLink(page - 1)} className="btn btn-secondary btn-sm">
                Previous
              </Link>
            )}
            {page < pages && (
              <Link href={pageLink(page + 1)} className="btn btn-secondary btn-sm">
                Next
              </Link>
            )}
          </span>
        </nav>
      )}
    </main>
  );
}
