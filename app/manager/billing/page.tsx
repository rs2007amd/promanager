import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HistoryList } from "@/app/admin/history-list";
import { ActionButton } from "@/components/action-button";
import { LocalTime } from "@/components/local-time";
import { PageHeader } from "@/components/page-header";
import { requireCompany } from "@/lib/authz";
import { getBillingInfo, trySyncBilling, type BillingInfo } from "@/lib/billing";
import { getCompanyEvents } from "@/lib/companies";
import type { CompanyPlan } from "@/lib/generated/prisma/client";
import { FREE_UNITS, daysLeft, formatMoney, isSubscribed, monthlyCents, planNames } from "@/lib/plan-rules";
import { countUnits, currentPlan, getArchivedUnits } from "@/lib/plans";
import { prisma } from "@/lib/prisma";
import { manageBilling, subscribe } from "./actions";

export const metadata: Metadata = { title: "Billing" };

const planEvents = ["TRIAL_STARTED", "TRIAL_CHANGED", "TRIAL_ENDED", "PLAN_CHANGED", "READ_ONLY_ON", "READ_ONLY_OFF", "CANCEL_PLANNED", "CANCEL_UNDONE", "PAYMENT_FAILED"] as const;

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ updated?: string | string[] }> }) {
  const { company, isOwner } = await requireCompany();
  if (!isOwner) notFound();
  // Back from Stripe, whose message to us may still be on its way
  if ((await searchParams).updated) await trySyncBilling(company.id);
  const plan = await currentPlan(company.id);
  if (!plan) notFound();

  const [units, archived, info, events] = await Promise.all([
    countUnits(prisma, company.id),
    getArchivedUnits(company.id),
    getBillingInfo(plan),
    getCompanyEvents({ companyId: company.id, action: { in: [...planEvents] } }, 10),
  ]);
  const subscribed = isSubscribed(plan.subscriptionStatus);

  return (
    <main className="page">
      <PageHeader title="Billing" description={`The plan of ${company.name}.`} />

      {info.testMode && (
        <p className="alert alert-info">Test mode: no real cards are charged. Use Stripe&apos;s test card 4242 4242 4242 4242.</p>
      )}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Current plan" value={planNames[plan.status]} note={planNote(plan)} />
        <Fact label="Units" value={String(units)} note={archived.size > 0 ? `${archived.size} archived, not counted` : undefined} />
        {plan.status === "TRIAL" && plan.trialEndsAt && (
          <Fact label="Trial days left" value={String(daysLeft(plan.trialEndsAt))} note={<>Ends <LocalTime date={plan.trialEndsAt} dayOnly /></>} />
        )}
        {plan.status !== "INTERNAL" && <NextCharge plan={plan} info={info} />}
      </section>

      {plan.status !== "INTERNAL" && (
        <section className="card max-w-2xl space-y-4">
          <h2 className="section-title">{subscribed ? "Your subscription" : "Subscribe to Paid"}</h2>
          <p className="text-sm text-muted">{explain(plan, units, info)}</p>
          {info.price && (
            <p className="text-sm">
              With {units} {units === 1 ? "unit" : "units"}: <span className="font-medium">{formatMoney(monthlyCents(info.price, units), info.price.currency)} a month</span>
              <span className="text-muted">
                {" "}
                (first {FREE_UNITS} units free, then {formatMoney(info.price.cents, info.price.currency)} each)
              </span>
            </p>
          )}
          {!subscribed && !info.available && <p className="alert alert-info">Subscriptions aren&apos;t available right now. Nothing is locked until they are.</p>}
          <div className="flex flex-wrap items-start gap-3">
            {!subscribed && info.available && <ActionButton action={subscribe} label="Subscribe" variant="primary" />}
            {info.hasCustomer && <ActionButton action={manageBilling} label="Manage billing" />}
          </div>
          {info.hasCustomer && <p className="text-xs text-muted">Manage billing opens Stripe, where you can change your card, see invoices, or cancel.</p>}
        </section>
      )}

      <section className="space-y-4">
        <h2 className="section-title">Plan history</h2>
        <HistoryList events={events} />
      </section>
    </main>
  );
}

function planNote(plan: CompanyPlan): string | undefined {
  if (plan.status === "INTERNAL") return "Never billed, no limits";
  if (plan.status === "FREE") return `Up to ${FREE_UNITS} units`;
  if (plan.status === "PAID" && plan.subscriptionStatus === "past_due") return "The last payment failed";
  return undefined;
}

function NextCharge({ plan, info }: { plan: CompanyPlan; info: BillingInfo }) {
  if (!isSubscribed(plan.subscriptionStatus)) return <Fact label="Next charge" value="None" />;
  if (plan.cancelAt) return <Fact label="Next charge" value="None" note={<>Your subscription ends <LocalTime date={plan.cancelAt} dayOnly /></>} />;
  if (!info.next) return <Fact label="Next charge" value="Unknown" note="Stripe couldn't be reached" />;
  return <Fact label="Next charge" value={formatMoney(info.next.cents, info.next.currency)} note={info.next.date && <LocalTime date={info.next.date} dayOnly />} />;
}

function explain(plan: CompanyPlan, units: number, info: BillingInfo): React.ReactNode {
  if (isSubscribed(plan.subscriptionStatus)) {
    if (plan.cancelAt) {
      const after = units <= FREE_UNITS ? "Then you move to the Free plan." : `Then your company becomes read-only, unless you go down to ${FREE_UNITS} units.`;
      return <>Your subscription is cancelled and ends on <LocalTime date={plan.cancelAt} dayOnly />. {after} You can undo this under Manage billing.</>;
    }
    return "The price follows your number of units by itself. Units you add or remove during a month are charged or credited for the rest of it on your next invoice.";
  }
  if (plan.status === "READ_ONLY") return `You have ${units} units, and the Free plan has up to ${FREE_UNITS}. Subscribe to make changes again, or archive or delete units until you have ${FREE_UNITS}.`;
  if (plan.status === "TRIAL") {
    if (!info.available) return "Your trial has everything, with no limit on units.";
    return "Your trial has everything, with no limit on units. If you subscribe now, you aren't charged before it ends.";
  }
  return `The Free plan has every feature, for up to ${FREE_UNITS} units. Subscribe to add more.`;
}

function Fact({ label, value, note }: { label: string; value: string; note?: React.ReactNode }) {
  return (
    <div className="card space-y-2">
      <div className="text-sm font-medium text-muted">{label}</div>
      <div className="text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
      {note && <div className="text-xs text-muted">{note}</div>}
    </div>
  );
}
