import Link from "next/link";
import type { CompanyPlan } from "@/lib/generated/prisma/client";
import { billingReady } from "@/lib/billing-stripe";
import { daysLeft } from "@/lib/plan-rules";
import { AlertIcon } from "./icons";

// Above every manager page: read-only for everyone, and the owner is told when
// the trial is about to end or a payment failed
export function PlanNotice({ plan, isOwner, now = new Date() }: { plan: CompanyPlan | null; isOwner: boolean; now?: Date }) {
  const text = plan && billingReady() ? noticeFor(plan, isOwner, now) : null;
  if (!text) return null;
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 sm:px-6">
      <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-warning/30 bg-warning-soft p-4 text-sm">
        <AlertIcon className="size-4 shrink-0 text-warning" />
        <p className="min-w-0 flex-1 basis-64">{text}</p>
        {isOwner && (
          <Link href="/manager/billing" className="btn btn-primary btn-sm">
            Go to Billing
          </Link>
        )}
      </div>
    </div>
  );
}

function noticeFor(plan: CompanyPlan, isOwner: boolean, now: Date): string | null {
  if (plan.status === "READ_ONLY") {
    const what = "Your company is read-only. You can still see everything, mark rent as paid, end leases, update maintenance requests, and archive or delete units.";
    return `${what} ${isOwner ? "Subscribe, or go down to 3 units, to make other changes." : "The owner can subscribe on the Billing page."}`;
  }
  if (!isOwner) return null;
  if (plan.subscriptionStatus === "past_due") return "Your last payment failed. Check your card, so your plan doesn't end.";
  if (plan.status === "TRIAL" && plan.trialEndsAt) {
    const days = daysLeft(plan.trialEndsAt, now);
    if (days <= 7) return days === 0 ? "Your free trial has ended." : `Your free trial ends in ${days} ${days === 1 ? "day" : "days"}.`;
  }
  return null;
}
