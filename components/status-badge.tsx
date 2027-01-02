type Tone = "success" | "warning" | "danger" | "brand" | "neutral";

const tones: Record<Tone, string> = {
  success: "bg-success-soft text-success ring-success/25",
  warning: "bg-warning-soft text-warning ring-warning/25",
  danger: "bg-danger-soft text-danger ring-danger/25",
  brand: "bg-brand-soft text-brand ring-brand/25",
  neutral: "bg-surface-muted text-muted ring-line",
};

// Maps the app's status values to a label and colour
const known: Record<string, { label: string; tone: Tone }> = {
  ACTIVE: { label: "Active", tone: "success" },
  ENDED: { label: "Ended", tone: "neutral" },
  PENDING: { label: "Pending", tone: "warning" },
  OCCUPIED: { label: "Occupied", tone: "brand" },
  VACANT: { label: "Vacant", tone: "neutral" },
  PAID: { label: "Paid", tone: "success" },
  REFUNDED: { label: "Refunded", tone: "neutral" },
  PROCESSING: { label: "Processing", tone: "brand" },
  FAILED: { label: "Failed", tone: "danger" },
  OVERDUE: { label: "Overdue", tone: "danger" },
  DUE: { label: "Due", tone: "warning" },
  OPEN: { label: "Open", tone: "warning" },
  ASSIGNED: { label: "Assigned", tone: "brand" },
  SCHEDULED: { label: "Scheduled", tone: "brand" },
  DISABLED: { label: "Disabled", tone: "danger" },
  REMOVED: { label: "Removed", tone: "danger" },
  INVITED: { label: "Invited", tone: "brand" },
  INVITE_EXPIRED: { label: "Invitation expired", tone: "warning" },
  INVITE_CANCELLED: { label: "Invitation cancelled", tone: "neutral" },
  NO_LOGIN: { label: "No login", tone: "neutral" },
  COMPLETED: { label: "Completed", tone: "success" },
};

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${tones[tone]}`}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const entry = known[status] ?? { label: status.replace(/_/g, " ").toLowerCase(), tone: "neutral" as Tone };
  return <Badge tone={entry.tone}>{label ?? entry.label}</Badge>;
}
