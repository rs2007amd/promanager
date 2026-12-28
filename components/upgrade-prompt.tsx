import Link from "next/link";

// For a unit that doesn't fit in the Free plan
export function UpgradePrompt({ text, isOwner }: { text: string; isOwner: boolean }) {
  return (
    <div role="status" className="space-y-3 rounded-2xl border border-brand/30 bg-brand-soft p-4 text-sm">
      <p className="font-semibold">Upgrade to Paid</p>
      <p>{text}</p>
      {isOwner ? (
        <Link href="/manager/billing" className="btn btn-primary btn-sm">
          Upgrade to Paid
        </Link>
      ) : (
        <p className="text-muted">Ask your company&apos;s owner to upgrade on the Billing page.</p>
      )}
    </div>
  );
}
