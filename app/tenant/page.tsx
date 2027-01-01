import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { ArrowRightIcon, CheckIcon, CreditCardIcon, HomeIcon, WrenchIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { refreshVerifying } from "@/lib/bank-verification";
import { money } from "@/lib/charges";
import { getTenantCompany } from "@/lib/company-status";
import { prisma } from "@/lib/prisma";
import { isOverdue } from "@/lib/time-zone";

export default async function TenantHome() {
  const session = await auth();
  if (session?.user.role !== "TENANT") redirect("/login");

  await refreshVerifying({ lease: { tenant: { userId: session.user.id } } });
  const lease = await prisma.lease.findFirst({
    where: { status: "ACTIVE", tenant: { userId: session.user.id } },
    include: {
      unit: { include: { property: true } },
      payments: {
        where: { status: { notIn: ["PAID", "REFUNDED"] } },
        orderBy: { dueDate: "asc" },
      },
    },
  });

  const firstName = session.user.name?.split(" ")[0] ?? "there";

  if (!lease) {
    return (
      <main className="page-narrow">
        <PageHeader title={`Welcome, ${firstName}`} />
        <div className="empty">
          <span className="grid size-10 place-items-center rounded-full bg-brand-soft text-brand">
            <HomeIcon className="size-5" />
          </span>
          <p className="font-medium text-foreground">No active lease yet</p>
          <p>Contact your property manager to get set up.</p>
        </div>
      </main>
    );
  }

  const company = await getTenantCompany(session.user.id);
  const processing = lease.payments.filter((p) => p.status === "PROCESSING");
  const unpaid = lease.payments.filter((p) => p.status !== "PROCESSING");
  const nextDue = unpaid[0];
  const overdue = nextDue ? isOverdue(nextDue.dueDate, lease.unit.property) : false;
  const verifying = nextDue?.status === "VERIFYING";
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" });

  return (
    <main className="page-narrow">
      <PageHeader title={`Welcome, ${firstName}`} description="Here's everything about your home in one place." />

      {/* Rent hero */}
      {nextDue ? (
        <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 p-6 text-white shadow-lg shadow-indigo-500/20 sm:p-8">
          <div aria-hidden="true" className="pointer-events-none absolute -top-16 -right-16 size-56 rounded-full bg-white/15 blur-2xl" />
          <div className="relative flex flex-wrap items-end justify-between gap-6">
            <div className="space-y-1">
              <p className="text-sm font-medium text-white/80">{overdue ? "Overdue since" : "Next payment due"} {fmt(nextDue.dueDate)}</p>
              <p className="text-4xl font-semibold tracking-tight tabular-nums">
                {money(Number(nextDue.amount))}
              </p>
              {verifying && <p className="font-medium">Verify your bank account to finish paying</p>}
              {unpaid.length > 1 && (
                <p className="text-sm text-white/80">+ {unpaid.length - 1} more unpaid</p>
              )}
            </div>
            <Link
              href="/tenant/payments"
              className="btn bg-white text-indigo-700 shadow-sm hover:bg-white/90"
            >
              <CreditCardIcon /> {verifying ? "Finish paying" : company?.canPayOnline ? "Pay now" : "See payments"}
            </Link>
          </div>
        </section>
      ) : (
        <section className="card flex items-center gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-success-soft text-success">
            <CheckIcon className="size-5" />
          </span>
          <div>
            <p className="font-semibold">{processing.length > 0 ? "Your payment is processing" : <>You&rsquo;re all paid up</>}</p>
            <p className="text-sm text-muted">
              {processing.length > 0 ? "Bank payments usually take about 4 business days to clear." : "Nothing due right now. Thanks!"}
            </p>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <section className="card space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="section-title">Your lease</h2>
            <StatusBadge status={lease.status} />
          </div>
          <div>
            <p className="font-medium">
              {lease.unit.property.name}, Unit {lease.unit.unitNumber}
            </p>
            <p className="text-sm text-muted">
              {lease.unit.property.address}, {lease.unit.property.city}, {lease.unit.property.state}{" "}
              {lease.unit.property.zip}
            </p>
            {company && <p className="text-sm text-muted">Managed by {company.name}</p>}
          </div>
          <dl className="grid grid-cols-2 gap-3 border-t border-line pt-4 text-sm">
            <div>
              <dt className="text-xs text-muted">Monthly rent</dt>
              <dd className="font-medium tabular-nums">${Number(lease.rentAmount).toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Due on</dt>
              <dd className="font-medium">Day {lease.dueDay}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-muted">Term</dt>
              <dd className="font-medium">
                {fmt(lease.startDate)} – {fmt(lease.endDate)}
              </dd>
            </div>
          </dl>
        </section>

        <div className="grid gap-4">
          <QuickLink
            href="/tenant/payments"
            icon={<CreditCardIcon className="size-5" />}
            title="Payments"
            text={company?.canPayOnline ? "See your rent history and pay online" : "See your rent history"}
          />
          <QuickLink
            href="/tenant/maintenance"
            icon={<WrenchIcon className="size-5" />}
            title={company?.disabled ? "Repairs" : "Need a repair?"}
            text={company?.disabled ? "See your maintenance requests" : "Submit a maintenance request"}
          />
        </div>
      </div>
    </main>
  );
}

function QuickLink({
  href,
  icon,
  title,
  text,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <Link href={href} className="card group flex items-center gap-4 transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-md">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold group-hover:text-brand">{title}</p>
        <p className="text-sm text-muted">{text}</p>
      </div>
      <ArrowRightIcon className="size-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-brand" />
    </Link>
  );
}
